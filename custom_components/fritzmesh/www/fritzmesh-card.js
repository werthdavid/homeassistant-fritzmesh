/**
 * FRITZ!Box Mesh Topology Card  –  v1.1.0
 *
 * A custom Lovelace card that visualises the FRITZ!Box mesh network as a
 * hierarchical tree diagram:
 *
 *   ┌──────────┐        Clients
 *   │ FRITZ!Box│ ────── ≡ Laptop (WiFi 5 GHz → 867 Mbit/s)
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
 *   title: FRITZ!Box Mesh               # optional; omit to use default title,
 *                                       # set to "" to hide the header entirely
 *   hide_offline_nodes: true            # optional; hide repeaters with
 *                                       # disconnected uplinks
 *   show_client_network: true           # optional; mark WiFi clients as guest
 *                                       # or home network (default: false)
 *   show_wifi_standard: true            # optional; add the WiFi standard to
 *                                       # the connection label (default: false)
 *   group_by_connection: true           # optional; list clients grouped by
 *                                       # connection: LAN, then WiFi by band
 *   color_lines_by_speed: true          # optional; colour client lines and
 *                                       # node uplink lines by speed (default: false)
 *   speed_threshold_low: 50             # Mbit/s; below → speed_color_low
 *   speed_threshold_medium: 100         # Mbit/s; below → speed_color_medium
 *   speed_color_low: "#f44336"
 *   speed_color_medium: "#ffc107"
 *   speed_color_high: "#4caf50"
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

const CARD_VERSION = "1.9.16";

// Top-level guard: runs the instant the script is parsed, before any class
// or constant definition. Visible in console at "Info" level.
console.info("[fritzmesh-card] script executing, version", CARD_VERSION,
  "| already defined:", !!customElements.get("fritzmesh-card"));

// ── Inline SVG icons ──────────────────────────────────────────────────────────
//
// All icons are Material Design SVGs embedded as strings.  Using inline SVGs
// avoids any dependency on external icon libraries (like mdi) that might not
// be available when the card is first loaded.
//
// Each icon is stored as a string of raw <svg> markup so it can be inserted
// directly into innerHTML without escaping.

const ICON = {
  // Router icon – used for the master FRITZ!Box panel on the left.
  router: `<svg viewBox="0 0 24 24" fill="currentColor">
    <path d="M20.2 5.9l.8-.8C19.6 3.7 17.9 3 16 3s-3.6.7-4.8 1.8l.8.8C13 4.6
    14.4 4 16 4s3 .6 4.2 1.9zM19.4 6.7c-.9-.9-2.1-1.4-3.4-1.4s-2.5.5-3.4
    1.4l.8.8C14.1 6.8 15 6.4 16 6.4s1.9.4 2.6 1.1l.8-.8zM19
    13h-2V9h-2v4H4c-1.1 0-2 .9-2 2v4c0 1.1.9 2 2 2h15c1.1 0 2-.9
    2-2v-4c0-1.1-.9-2-2-2zm0 6H4v-4h15v4zM6 17.5C6 18.3 5.3 19 4.5
    19S3 18.3 3 17.5 3.7 16 4.5 16 6 16.7 6 17.5z"/>
  </svg>`,

  // Access point / repeater icon – used in slave node cards.
  ap: `<svg viewBox="0 0 24 24" fill="currentColor">
    <path d="M12 3C6.95 3 3.15 5.85 2 9.7L3.72 10C4.73 6.79 8.1 4.5 12
    4.5c3.9 0 7.27 2.29 8.28 5.5L22 9.7C20.85 5.85 17.05 3 12 3zm0
    4c-2.44 0-4.44 1.46-5.2 3.5L8.6 11c.6-1.39 1.99-2.38 3.4-2.38s2.8.99
    3.4 2.38l1.8-.5C16.44 8.46 14.44 7 12 7zm0 4c-1.1 0-2 .9-2 2s.9 2 2
    2 2-.9 2-2-.9-2-2-2zm0 5c-.55 0-1 .45-1 1v4h2v-4c0-.55-.45-1-1-1z"/>
  </svg>`,

  // WiFi signal icon – shown next to wireless client rows.
  wifi: `<svg viewBox="0 0 24 24" fill="currentColor">
    <path d="M1 9l2 2c4.97-4.97 13.03-4.97 18 0l2-2C16.93 2.93 7.08 2.93
    1 9zm8 8l3 3 3-3c-1.65-1.66-4.34-1.66-6 0zm-4-4l2 2c2.76-2.76 7.24-2.76
    10 0l2-2C15.14 9.14 8.87 9.14 5 13z"/>
  </svg>`,

  // Ethernet plug icon – shown next to wired client rows.
  lan: `<svg viewBox="0 0 24 24" fill="currentColor">
    <path d="M8 3H5L2 7l3 4h3l1.5 2H9c-1.1 0-2 .9-2 2v4c0 1.1.9 2 2
    2h6c1.1 0 2-.9 2-2v-4c0-1.1-.9-2-2-2h-1.5L15 11h3l3-4-3-4h-3l-3
    4v.17L10 8.83V8l-2-5zm1 10h6v4H9v-4z"/>
  </svg>`,

  // Suitcase – WiFi client on the guest network.
  guest: `<svg viewBox="0 0 24 24" fill="currentColor">
    <path d="M10 2h4a2 2 0 0 1 2 2v2h4a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H4a2 2 0
    0 1-2-2V8a2 2 0 0 1 2-2h4V4a2 2 0 0 1 2-2zm4 4V4h-4v2h4z"/>
  </svg>`,

  // House – WiFi client on the home network.
  home: `<svg viewBox="0 0 24 24" fill="currentColor">
    <path d="M10 20v-6h4v6h5v-8h3L12 3 2 12h3v8z"/>
  </svg>`,

  // Question-mark circle – used for the "Unassigned" section and error state.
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

// ── Utility helpers ───────────────────────────────────────────────────────────

/**
 * HTML-escape a value for safe insertion into innerHTML.
 *
 * Converts the value to a string (treating null/undefined as ""), then
 * replaces the five characters that have special meaning in HTML:
 *   &  →  &amp;
 *   <  →  &lt;
 *   >  →  &gt;
 *   "  →  &quot;
 *
 * @param {*} s - Value to escape (anything with a toString method).
 * @returns {string} HTML-safe string ready for insertion into innerHTML.
 */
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

/**
 * Update the children of `oldParent` in place so they match `newParent`.
 *
 * Used instead of replacing innerHTML on every data refresh: nodes that are
 * unchanged stay untouched (no flicker, hover/selection/focus survive), and
 * only differing text, attributes or rows are written.  Children are matched
 * by position; a node of a different kind is replaced as a whole.
 * Nodes are moved out of `newParent`, which is a throw-away template.
 *
 * @param {Node} oldParent - Live parent node in the card's shadow DOM.
 * @param {Node} newParent - Freshly parsed parent holding the target content.
 */
function morphChildren(oldParent, newParent) {
  let oldNode = oldParent.firstChild;
  let newNode = newParent.firstChild;
  while (newNode) {
    const nextNew = newNode.nextSibling;
    if (!oldNode) {
      oldParent.appendChild(newNode);
    } else {
      const nextOld = oldNode.nextSibling;
      if (oldNode.nodeType !== newNode.nodeType || oldNode.nodeName !== newNode.nodeName) {
        oldParent.replaceChild(newNode, oldNode);
      } else if (oldNode.nodeType === Node.ELEMENT_NODE) {
        if (!oldNode.isEqualNode(newNode)) {
          morphAttributes(oldNode, newNode);
          morphChildren(oldNode, newNode);
        }
      } else if (oldNode.nodeValue !== newNode.nodeValue) {
        oldNode.nodeValue = newNode.nodeValue;
      }
      oldNode = nextOld;
    }
    newNode = nextNew;
  }
  while (oldNode) {
    const nextOld = oldNode.nextSibling;
    oldParent.removeChild(oldNode);
    oldNode = nextOld;
  }
}

/** Make the attributes of `oldEl` equal to those of `newEl`. */
function morphAttributes(oldEl, newEl) {
  for (const name of oldEl.getAttributeNames()) {
    if (!newEl.hasAttribute(name)) oldEl.removeAttribute(name);
  }
  for (const name of newEl.getAttributeNames()) {
    const value = newEl.getAttribute(name);
    if (oldEl.getAttribute(name) !== value) oldEl.setAttribute(name, value);
  }
}

function sanitizeThreshold(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

const SPEED_DEFAULTS = {
  low: 50,              // Mbit/s – below this the uplink line is "low"
  medium: 100,          // Mbit/s – below this the uplink line is "medium"
  colorLow: "#f44336",
  colorMedium: "#ffc107",
  colorHigh: "#4caf50",
};

function cfgBool(value, fallback) {
  return value === undefined ? fallback : value === true;
}

/**
 * Format a speed value from kbit/s to a human-readable string.
 *
 * The FRITZ!Box reports all speeds in kbit/s.  This function converts them to
 * the most appropriate unit:
 *   ≥ 1 000 000 kbit/s → Gbit/s  (e.g. 2 500 000 → "2.5 Gbit/s")
 *   ≥ 1 000 kbit/s     → Mbit/s  (e.g.   867 000 → "867 Mbit/s")
 *   < 1 000 kbit/s     → kbit/s  (e.g.       720 → "720 kbit/s")
 *
 * @param {number|null|undefined} kbps - Speed in kbit/s.
 * @returns {string|null} Formatted string, or null if the value is falsy/zero.
 */
function fmtSpeed(kbps) {
  if (!kbps || kbps <= 0) return null;
  if (kbps >= 1_000_000) return `${(kbps / 1_000_000).toFixed(1)} Gbit/s`;
  if (kbps >= 1_000)     return `${Math.round(kbps / 1_000)} Mbit/s`;
  return `${kbps} kbit/s`;
}

/**
 * Extract the WiFi frequency band from a FRITZ!Box interface name string.
 *
 * FRITZ!Box encodes band and radio information in the interface name field,
 * for example:
 *   "AP:5G:0"   → 5 GHz WiFi
 *   "AP:2G:0"   → 2.4 GHz WiFi
 *   "LAN:1"     → Wired Ethernet port 1
 *   "ETH:0"     → Wired Ethernet (alternative naming)
 *
 * @param {string|null|undefined} ifaceName - The interface_name field from the topology.
 * @returns {string|null} Human-readable band/medium string, or null if unrecognised.
 */
function getBand(ifaceName) {
  if (!ifaceName) return null;
  const u = ifaceName.toUpperCase();
  if (u.includes("6G"))                          return "6 GHz";
  if (u.includes("5G"))                          return "5 GHz";
  if (u.includes("2G") || u.startsWith("AP:2"))  return "2,4 GHz";   // German decimal comma
  if (u.startsWith("LAN") || u.startsWith("ETH")) return "LAN";
  return null;
}

/**
 * Return true when a WiFi interface belongs to the guest network.
 *
 * The FRITZ!Box names guest access points "AP_GUEST:2G:0", "AP_GUEST:5G:0", …
 *
 * @param {string|null|undefined} ifaceName - The interface_name field from the topology.
 * @returns {boolean}
 */
function isGuestInterface(ifaceName) {
  return typeof ifaceName === "string" && ifaceName.toUpperCase().includes("GUEST");
}

/**
 * Build the connection label string shown next to each client row.
 *
 * Examples:
 *   WiFi client on 5 GHz at 867 Mbit/s → "5 GHz → 867 Mbit/s"
 *   WiFi client, no speed data          → "WiFi"
 *   LAN client at 1 Gbit/s             → "LAN → 1.0 Gbit/s"
 *   LAN client, no speed data          → "LAN"
 *
 * For WiFi clients, we prefer cur_rx_kbps (current actual speed) over
 * max_rx_kbps (negotiated maximum) because the current speed is more
 * informative.  For LAN clients, max speed is usually the more stable
 * and reliable number.
 *
 * @param {Object} c - Client object from the topology attributes.
 * @param {string} c.connection_type  - "WLAN" or "LAN".
 * @param {string} c.interface_name   - FRITZ!Box interface name (for band detection).
 * @param {number} c.cur_rx_kbps      - Current receive throughput in kbit/s.
 * @param {number} c.max_rx_kbps      - Maximum (negotiated) receive speed in kbit/s.
 * @returns {string} Connection label suitable for display in the card.
 */
const WIFI_BAND_LABELS = { "2.4": "2,4 GHz", "5": "5 GHz", "6": "6 GHz" };

/**
 * Band label of a client: the band the integration derived from the channel
 * frequency (wifi_band), falling back to the interface name for older
 * integration versions.
 *
 * @param {Object} c - Client object from the topology attributes.
 * @returns {string|null} "2,4 GHz" | "5 GHz" | "6 GHz" | "LAN" | null
 */
function clientBand(c) {
  return WIFI_BAND_LABELS[c?.wifi_band] ?? getBand(c?.interface_name);
}

function connLabel(c, showStandard = false) {
  if (c.connection_type === "WLAN") {
    // Fall back to a generic "WiFi" label when the band is unknown.
    let band = clientBand(c) ?? "WiFi";
    if (showStandard && c.wifi_standard) band += ` · ${c.wifi_standard}`;
    // Prefer current speed; fall back to negotiated max if current is zero.
    const spd  = fmtSpeed(c.cur_rx_kbps || c.max_rx_kbps);
    return spd ? `${band} → ${spd}` : band;
  }
  // LAN: prefer max speed (more stable than instantaneous current speed).
  const spd = fmtSpeed(c.max_rx_kbps || c.cur_rx_kbps);
  return spd ? `LAN → ${spd}` : "LAN";
}

/**
 * Comparator for sorting client device arrays.
 *
 * Sort order:
 *   1. Connected devices before disconnected ones (so active devices are
 *      always visible at the top of each mesh node's client list).
 *   2. Alphabetically by name (falling back to MAC address if no name).
 *
 * Designed for use with Array.prototype.sort().
 *
 * @param {Object} a - First client object.
 * @param {Object} b - Second client object.
 * @returns {number} Negative if a < b, positive if a > b, 0 if equal.
 */
const clientSort = (a, b) => {
  // Primary sort: connection state.  "CONNECTED" sorts before everything else.
  if (a.connection_state !== b.connection_state)
    return a.connection_state === "CONNECTED" ? -1 : 1;
  // Secondary sort: alphabetical by display name, falling back to MAC.
  return (a.name || a.mac || "").localeCompare(b.name || b.mac || "");
};

/**
 * Rank of a client's connection type, used by the "group_by_connection"
 * option: LAN first, then WiFi by increasing band, unknown WiFi after that.
 *
 * @param {Object} c - Client object from the topology attributes.
 * @returns {number} Lower values sort first.
 */
function connectionRank(c) {
  if (c?.connection_type === "LAN") return 0;
  if (c?.connection_type === "WLAN") {
    const band = clientBand(c);
    if (band === "2,4 GHz") return 1;
    if (band === "5 GHz")   return 2;
    if (band === "6 GHz")   return 3;
    return 4;
  }
  return 5;
}

// ── Card component ─────────────────────────────────────────────────────────────
//
// FritzMeshCard is a standard Web Component (extends HTMLElement).
// Home Assistant requires custom cards to:
//   1. Extend HTMLElement (not LitElement or any other framework class).
//   2. Implement setConfig(config) to accept card YAML configuration.
//   3. Implement a `set hass(hass)` setter called whenever HA state changes.
//   4. Optionally implement getCardSize() to help the layout engine.
//   5. Register with customElements.define().

class FritzMeshCard extends HTMLElement {
  constructor() {
    super();
    // Attach a Shadow DOM to encapsulate styles from the rest of the dashboard.
    // mode: "open" allows external JS to access shadowRoot if needed.
    this.attachShadow({ mode: "open" });

    // _config stores the card YAML options set by setConfig().
    this._config  = null;
    this._hass = null;

    // _lastKey is a JSON snapshot of the previous state attributes.
    // We compare it on every `set hass()` call to skip re-renders when
    // nothing has changed, avoiding unnecessary DOM updates.
    this._lastKey = "";
    this._sizeMode = "";
    this._resizeObserver = null;

    // Click / keyboard handling for device names and IPs is delegated to the
    // shadow root, so it keeps working for rows added by later data updates.
    this._wireClientActions();
  }

  /**
   * Return a minimal stub configuration so the card editor can show a preview.
   * Called by the HA dashboard editor when the user selects this card type.
   *
   * @returns {Object} Default card configuration.
   */
  static getStubConfig() {
    return { entity: "sensor.fritz_box_mesh_192_168_178_1_topology" };
  }

  /**
   * Return the custom element used as the visual UI editor for this card.
   * HA calls this method when the user switches to the "Visual Editor" tab in
   * the card configuration dialog.
   *
   * @returns {HTMLElement} An instance of FritzMeshCardEditor.
   */
  static getConfigElement() {
    return document.createElement("fritzmesh-card-editor");
  }

  /**
   * Accept the card configuration from the YAML/UI editor.
   *
   * Called by HA once when the card is first created (or when the user edits
   * the YAML).  Must throw an Error if the configuration is invalid, because
   * HA will display that error message to the user.
   *
   * @param {Object} config - Parsed card YAML as a plain object.
   * @param {string} config.entity - Entity ID of the FritzMeshTopologySensor.
   * @param {string} [config.title] - Optional card header text.
   * @throws {Error} If `entity` is missing from the configuration.
   */
  connectedCallback() {
    // Ensure the shadow DOM is never empty while the card waits for the
    // first hass update.  An empty shadow root can confuse HA's card loader.
    if (!this.shadowRoot.innerHTML) {
      this._buildSkeleton();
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
    // Log at `info` level so it always appears in the browser console
    // (unlike `debug` which requires enabling "Verbose" in DevTools).

    if (!config?.entity) {
      const msg = `fritzmesh-card: \`entity\` is missing or empty. ` +
        `Received config: ${JSON.stringify(config)}`;
      console.error(msg);
      throw new Error(msg);
    }
    // Backward compatibility: old configs may still carry "none".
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
      throw new Error(
        "fritzmesh-card: transfer_metric_mode must be 'aggregate', 'uplink', 'max_single', or 'average'"
      );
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
      color_lines_by_speed: cfgBool(config.color_lines_by_speed, false),
      group_by_connection: cfgBool(config.group_by_connection, false),
      speed_threshold_low: sanitizeThreshold(config.speed_threshold_low, SPEED_DEFAULTS.low),
      speed_threshold_medium: sanitizeThreshold(config.speed_threshold_medium, SPEED_DEFAULTS.medium),
      speed_color_low: sanitizeHexColor(config.speed_color_low, SPEED_DEFAULTS.colorLow),
      speed_color_medium: sanitizeHexColor(config.speed_color_medium, SPEED_DEFAULTS.colorMedium),
      speed_color_high: sanitizeHexColor(config.speed_color_high, SPEED_DEFAULTS.colorHigh),
      show_node_model: cfgBool(config.show_node_model, true),
      show_node_firmware: cfgBool(config.show_node_firmware, true),
      show_node_vendor: cfgBool(config.show_node_vendor, false),
      show_node_mac: cfgBool(config.show_node_mac, false),
      show_node_ip: cfgBool(config.show_node_ip, false),
      show_uplink_interface: cfgBool(config.show_uplink_interface, false),
      show_uplink_state: cfgBool(config.show_uplink_state, false),
      show_client_connection: cfgBool(config.show_client_connection, true),
      show_client_ip: cfgBool(config.show_client_ip, true),
      show_client_mac: cfgBool(config.show_client_mac, false),
      show_client_interface: cfgBool(config.show_client_interface, false),
      show_client_network: cfgBool(config.show_client_network, false),
      show_wifi_standard: cfgBool(config.show_wifi_standard, false),
      show_client_rates: cfgBool(config.show_client_rates, false),
      show_node_rate: cfgBool(config.show_node_rate, true),
      show_node_tx: cfgBool(config.show_node_tx, true),
      show_node_rx: cfgBool(config.show_node_rx, true),
    };

    // Config-only changes (e.g. colors/font scale) should re-render immediately
    // even when the entity attributes themselves didn't change.
    this._lastKey = "";
    if (this._hass) {
      const state = this._hass?.states?.[this._config.entity];
      this._render(state);
    }
  }

  /**
   * Receive the latest HA state from the dashboard.
   *
   * HA calls this setter whenever *any* entity state changes, not just the
   * one this card cares about.  We therefore:
   *   1. Look up only our configured entity in hass.states.
   *   2. Serialise its attributes to a JSON string.
   *   3. Compare with the previous serialisation (_lastKey).
   *   4. Only re-render if something actually changed.
   *
   * @param {Object} hass - The full Home Assistant state object.
   */
  set hass(hass) {
    if (!this._config) return;
    this._hass = hass;

    const state = hass?.states?.[this._config.entity];
    // Serialise the entire attributes object as a cache key.
    // Using JSON.stringify on attributes catches any nested change.
    const key   = JSON.stringify(state?.attributes);

    // Bail out early if the attributes haven't changed since the last render.
    if (key === this._lastKey) return;

    this._lastKey = key;
    try {
      this._render(state);
    } catch (e) {
      console.error("fritzmesh-card render error:", e);
      this._setHTML("FRITZ!Box Mesh Topology", `
        <div class="msg warn">
          ${ICON.unknown}
          <span>Render error: <code>${esc(String(e))}</code></span>
        </div>`);
    }
  }

  /**
   * Estimate the card height in grid rows for the dashboard layout engine.
   *
   * HA uses this value to pre-allocate space in the grid before the card
   * renders.  We compute it from the number of nodes and total client count
   * to produce a reasonable estimate.
   *
   * Formula: max(4, ceil((nodes × 3 + totalClients) / 4))
   *   - Each mesh node contributes ~3 rows (header + a few clients).
   *   - Each client contributes 1 row.
   *   - Minimum size is 4 rows so the card is never tiny.
   *
   * @returns {number} Estimated height in grid rows (integer ≥ 4).
   */
  getCardSize() {
    const nodes   = this._lastKey ? (JSON.parse(this._lastKey)?.mesh_nodes ?? []) : [];
    const clients = nodes.reduce((s, n) => s + (n.clients?.length ?? 0), 0);
    return Math.max(4, Math.ceil((nodes.length * 3 + clients) / 4));
  }

  /**
   * Default grid behavior for dashboard Sections view.
   * Users can still override this with per-card `grid_options` in UI/YAML.
   */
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

  // ── Render ────────────────────────────────────────────────────────────────

  /**
   * Main render method: build the full card HTML from the entity state.
   *
   * Called by the `set hass()` setter only when the topology attributes have
   * changed.  Sets the shadow DOM innerHTML via _setHTML().
   *
   * @param {Object|undefined} state - HA entity state object, or undefined if
   *                                   the entity doesn't exist yet.
   */
  _render(state) {
    // Determine the card title.  config.title=undefined → use default.
    // config.title="" → hide the header entirely (by passing an empty string
    // to _setHTML which renders no header element for falsy values).
    const title = this._config.title !== undefined
      ? this._config.title
      : "FRITZ!Box Mesh Topology";

    // Handle missing or unavailable entity state.
    if (!state || state.state === "unavailable") {
      this._setHTML(title, `
        <div class="msg warn">
          ${ICON.unknown}
          Entity <code>${esc(this._config.entity)}</code> is unavailable.
        </div>`);
      return;
    }

    // Extract the topology data from the entity's extra_state_attributes.
    const attrs      = state.attributes ?? {};
    const nodes      = attrs.mesh_nodes ?? [];         // array of mesh node objects
    const unassigned = attrs.unassigned_clients ?? []; // clients with no known parent node
    const host       = attrs.host ?? "";               // FRITZ!Box IP for display

    // Show a placeholder while waiting for the first coordinator update.
    if (!nodes.length) {
      this._setHTML(title,
        `<div class="msg">No topology data yet — waiting for first coordinator update.</div>`);
      return;
    }

    // Identify the master node (role === "master") and all slave repeaters.
    // The topology sensor always sorts master first, but we find it explicitly
    // for clarity and resilience.
    const master = nodes.find((n) => n.role === "master") ?? nodes[0];
    let slaves = this._sortSlaveNodes(nodes.filter((n) => n !== master));
    if (this._config.hide_offline_nodes) {
      slaves = slaves.filter((node) => this._isNodeOnline(node));
    }
    const slaveTree = this._buildSlaveTree(master, slaves);

    // Build the two-column layout:
    //   Left  → sticky master panel (blue gradient card with router icon)
    //   Right → scrollable tree of sections (master clients, then each slave)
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

  // ── Left panel ─────────────────────────────────────────────────────────────

  /**
   * Render the left-hand master FRITZ!Box panel.
   *
   * This panel is sticky-positioned so it stays visible while the user scrolls
   * through a long list of slaves and clients on the right.
   *
   * @param {Object} node - The master MeshNode object from topology attributes.
   * @param {string} host - FRITZ!Box IP/hostname from the topology attributes.
   * @returns {string} HTML string for the master panel div.
   */
  _masterPanel(node, host) {
    const nodeRates = this._nodeRateLabel(node);
    const showModel = this._config?.show_node_model === true;
    const showFirmware = this._config?.show_node_firmware === true;
    const showNodeIp = this._config?.show_node_ip === true;
    return `
      <div class="master-panel">
        <div class="mp-icon">${ICON.router}</div>
        <div class="mp-name">${esc(node?.name ?? "FRITZ!Box")}</div>
        ${showModel && node?.model ? `<div class="mp-model">${esc(node.model)}</div>` : ""}
        ${showNodeIp && host ? `<div class="mp-ip">${esc(host)}</div>` : ""}
        ${showFirmware && node?.firmware ? `<div class="mp-fw">FW ${esc(node.firmware)}</div>` : ""}
        ${nodeRates ? `<div class="mp-rate">${ICON.transfer}<span>${esc(nodeRates)}</span></div>` : ""}
        <div class="mp-badge">HEIMNETZ</div>
      </div>`;
  }

  // ── Master section ─────────────────────────────────────────────────────────

  /**
   * Render the section showing clients directly connected to the master node.
   *
   * This is always the first section in the tree column.  Clients are sorted
   * (connected first, then alphabetically) before rendering.
   *
   * @param {Object} node - The master MeshNode object.
   * @returns {string} HTML string for the master clients section.
   */
  _masterSection(node) {
    // Sort a copy to avoid mutating the original attribute array.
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

  // ── Slave section ──────────────────────────────────────────────────────────

  /**
   * Render one section for a slave (repeater) mesh node and its clients.
   *
   * Each slave section shows:
   *   • A horizontal branch line from the backbone (solid=LAN, dashed=WiFi)
   *   • A badge ("LAN" or "WiFi") indicating how the slave connects to master
   *   • A slave card with the AP icon, repeater name, model, and badge
   *   • A list of client rows for devices connected to this repeater
   *
   * @param {Object} node - A slave MeshNode object from topology attributes.
   * @returns {string} HTML string for the slave section.
   */
  _slaveSection(node, childSections = "") {
    const clients  = this._sortClients(this._visibleClients([...(node?.clients ?? [])]));
    const nodeRates = this._nodeRateLabel(node);
    // parent_link_type is "WLAN" or "LAN"; default to "LAN" if missing.
    const linkType = node.parent_link_type || "LAN";
    const role = String(node?.role || "").toLowerCase();
    const isSwitch = role === "switch";
    const isWifi   = !isSwitch && linkType === "WLAN";
    const nodeBadge = isSwitch ? "SWITCH" : (isWifi ? "WIFI REPEATER" : "REPEATER");
    const nodeIcon = isSwitch ? ICON.lan : ICON.ap;
    const showModel = this._config?.show_node_model === true;
    const showFirmware = this._config?.show_node_firmware === true;
    const showVendor = this._config?.show_node_vendor === true;
    const showNodeMac = this._config?.show_node_mac === true;
    const showNodeIp = this._config?.show_node_ip === true;
    const showUplinkInterface = this._config?.show_uplink_interface === true;
    const showUplinkState = this._config?.show_uplink_state === true;
    const uplinkMeta = [];
    if (showUplinkInterface && node?.parent_interface_name) uplinkMeta.push(`Uplink ${node.parent_interface_name}`);
    if (showUplinkState && node?.parent_link_state) uplinkMeta.push(String(node.parent_link_state).toUpperCase());
    const linkColor = this._uplinkSpeedColor(node);
    const linkStyle = linkColor ? ` style="--link-color: ${linkColor}"` : "";

    return `
      <div class="section">
        <div class="section-row"${linkStyle}>
          <!-- Branch line: dashed for WiFi, solid for LAN -->
          <div class="h-line ${isWifi ? "wifi" : "lan"}"></div>
          <!-- Badge indicating the uplink medium to the parent mesh node -->
          <span class="row-label ${isWifi ? "wifi-label" : "lan-label"}">${isWifi ? "WiFi" : "LAN"}</span>
          <!-- Slave device card -->
          <div class="slave-card">
            <!-- Icon colour: blue for LAN-connected repeater, green for WiFi-connected -->
            <div class="sc-icon ${isWifi ? "sc-wifi" : "sc-lan"}">${nodeIcon}</div>
            <div class="sc-info">
              <div class="sc-name">${esc(node.name)}</div>
              ${showModel && node.model ? `<div class="sc-model">${esc(node.model)}</div>` : ""}
              ${showFirmware && node.firmware ? `<div class="sc-model">FW ${esc(node.firmware)}</div>` : ""}
              ${showVendor && node.vendor ? `<div class="sc-model">Vendor ${esc(node.vendor)}</div>` : ""}
              ${showNodeMac && node.mac ? `<div class="sc-model">MAC ${esc(node.mac)}</div>` : ""}
              ${showNodeIp && node.ip ? `<div class="sc-model">IP ${esc(node.ip)}</div>` : ""}
              ${uplinkMeta.length ? `<div class="sc-model">${esc(uplinkMeta.join(" · "))}</div>` : ""}
              ${nodeRates ? `<div class="sc-rate">${ICON.transfer}<span>${esc(nodeRates)}</span></div>` : ""}
              <div class="sc-badge">${nodeBadge}</div>
            </div>
          </div>
        </div>
        <!-- Client list for this repeater -->
        <div class="clients">
          ${clients.length
            ? clients.map((c) => this._clientRow(c)).join("")
            : '<div class="no-clients">No clients</div>'}
        </div>
        ${childSections ? `<div class="children">${childSections}</div>` : ""}
      </div>`;
  }

  /**
   * Colour for a node's uplink branch line, based on its uplink speed.
   *
   * Uses the slower of RX/TX (the bottleneck direction); per direction the
   * current rate is preferred, falling back to the negotiated maximum.
   * Returns "" (→ default line colour) when the feature is disabled, the
   * uplink is disconnected, or no speed data is available.
   */
  _uplinkSpeedColor(node) {
    const cfg = this._config;
    if (!cfg?.color_lines_by_speed || !node) return "";
    const linkState = String(node.parent_link_state || "").toUpperCase();
    if (linkState && linkState !== "CONNECTED") return "";
    const rx = Number(node.parent_cur_rx_kbps) || Number(node.parent_max_rx_kbps) || 0;
    const tx = Number(node.parent_cur_tx_kbps) || Number(node.parent_max_tx_kbps) || 0;
    const rates = [rx, tx].filter((v) => v > 0);
    if (!rates.length) return "";
    return this._speedColor(Math.min(...rates));
  }

  /**
   * Colour for a client's connection line.  Uses the same speed value that
   * connLabel() displays (WiFi: current RX, else max; LAN: max RX, else
   * current) so the colour always matches the visible label.
   */
  _clientSpeedColor(client) {
    if (!this._config?.color_lines_by_speed || !client) return "";
    if (client.connection_state !== "CONNECTED") return "";
    const kbps = client.connection_type === "WLAN"
      ? (Number(client.cur_rx_kbps) || Number(client.max_rx_kbps) || 0)
      : (Number(client.max_rx_kbps) || Number(client.cur_rx_kbps) || 0);
    return kbps > 0 ? this._speedColor(kbps) : "";
  }

  /** Map a speed in kbit/s to the configured low / medium / high colour. */
  _speedColor(kbps) {
    const cfg = this._config;
    const mbps = kbps / 1000;
    if (mbps < cfg.speed_threshold_low) return cfg.speed_color_low;
    if (mbps < cfg.speed_threshold_medium) return cfg.speed_color_medium;
    return cfg.speed_color_high;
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
    const renderChildren = (parentUid) => {
      const children = childrenByParent.get(parentUid) || [];
      return children.map((node) => {
        const uid = String(node?.uid || "");
        if (!uid || visited.has(uid)) return "";
        visited.add(uid);
        return this._slaveSection(node, renderChildren(uid));
      }).join("");
    };

    return renderChildren(masterUid);
  }

  // ── Unassigned section ─────────────────────────────────────────────────────

  /**
   * Render a section for clients that couldn't be assigned to any mesh node.
   *
   * Unassigned clients are rare in practice but can occur when the FRITZ!Box
   * reports a device in its host table but not in the mesh link graph (e.g.
   * a device that was recently connected and is being tracked by the router
   * but whose link entry has already expired).
   *
   * The section is visually distinguished by a dashed border and reduced
   * opacity on the "Unassigned" card, and uses the unknown icon.
   *
   * @param {Array} clients - Array of unassigned client objects.
   * @returns {string} HTML string for the unassigned section.
   */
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

  // ── Client row ─────────────────────────────────────────────────────────────

  /**
   * Render a single client device row.
   *
   * Each row contains (left to right):
   *   • A short horizontal line (solid=LAN, dashed=WiFi) connecting to the
   *     section backbone
   *   • A speed/band label (e.g. "5 GHz → 867 Mbit/s") from connLabel()
   *   • A small WiFi or LAN icon
   *   • The device name (hostname), highlighted in blue when connected
   *   • The IP address in monospace, if available
   *
   * Disconnected clients receive the ".off" CSS class which reduces opacity
   * to 38%, making them visually subordinate to connected devices.
   *
   * @param {Object} client - Client object from the topology attributes.
   * @param {string} client.connection_state - "CONNECTED" or other.
   * @param {string} client.connection_type  - "WLAN" or "LAN".
   * @param {string} [client.name]           - Device hostname.
   * @param {string} [client.mac]            - MAC address (fallback display name).
   * @param {string} [client.ip]             - IPv4 address.
   * @returns {string} HTML string for the client row div.
   */
  _clientRow(client) {
    const on    = client.connection_state === "CONNECTED";  // true → active/bright
    const wifi  = client.connection_type  === "WLAN";       // true → WiFi, false → LAN
    const showClientConn = this._config?.show_client_connection === true;
    const showClientMac = this._config?.show_client_mac === true;
    const showClientIface = this._config?.show_client_interface === true;
    const showClientNetwork = this._config?.show_client_network === true;
    const showClientRates = this._config?.show_client_rates === true;
    const labelParts = [];
    if (showClientConn) labelParts.push(connLabel(client, this._config?.show_wifi_standard === true));
    if (showClientIface && client.interface_name) labelParts.push(`IF ${client.interface_name}`);
    if (showClientRates) {
      const tx = fmtSpeed(client.cur_tx_kbps || client.max_tx_kbps);
      const rx = fmtSpeed(client.cur_rx_kbps || client.max_rx_kbps);
      if (tx || rx) labelParts.push(`TX ${tx || "-"} / RX ${rx || "-"}`);
    }
    if (showClientMac && client.mac) labelParts.push(`MAC ${client.mac}`);
    const label = labelParts.filter(Boolean).join(" · ");
    const name  = client.name || client.mac || "?";         // display name fallback chain
    const ip = client.ip || "";
    const showClientIp = this._config?.show_client_ip === true;
    const entityId = this._resolveMoreInfoEntityId(client);

    const clientLineColor = this._clientSpeedColor(client);
    const clientLineStyle = clientLineColor ? ` style="--link-color: ${clientLineColor}"` : "";
    return `
      <div class="client-row${on ? "" : " off"}">
        <!-- Branch line: dashed for WiFi, solid for LAN -->
        <div class="cl-line ${wifi ? "wifi" : "lan"}"${clientLineStyle}></div>
        <!-- Speed / band label -->
        <span class="cl-label">${esc(label)}</span>
        <!-- Connection type icon (WiFi waves or Ethernet plug) -->
        <span class="cl-icon">${wifi ? ICON.wifi : ICON.lan}</span>
        <!-- Guest / home network marker (WiFi clients only, optional) -->
        ${showClientNetwork && wifi
          ? (isGuestInterface(client.interface_name)
              ? `<span class="cl-icon cl-net guest" title="Guest network">${ICON.guest}</span>`
              : `<span class="cl-icon cl-net" title="Home network">${ICON.home}</span>`)
          : ""
        }
        <!-- Device hostname -->
        <button
          type="button"
          class="cl-name client-action"
          data-click-source="name"
          data-entity-id="${encodeURIComponent(entityId)}"
          data-ip="${encodeURIComponent(ip)}"
        >${esc(name)}</button>
        <!-- IP address (shown only when known) -->
        ${showClientIp && ip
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

  // ── Scaffold ───────────────────────────────────────────────────────────────

  /**
   * Write the complete card HTML to the shadow DOM.
   *
   * Wraps `body` in an <ha-card> element (HA's standard card web component)
   * with an optional header.  The <style> block is injected first so the
   * shadow DOM's scoped CSS applies to everything inside.
   *
   * @param {string} title - Card header text.  If falsy, no header is rendered.
   * @param {string} body  - Inner HTML to place inside the card body div.
   */
  _setHTML(title, body) {
    const root = this.shadowRoot;
    if (!root.querySelector("style[data-fm='config']") || !root.querySelector("ha-card")) {
      this._buildSkeleton();
    }

    // Theme / colour overrides live in their own <style> so the large static
    // stylesheet is never re-parsed.
    const cfgStyle = root.querySelector("style[data-fm='config']");
    const cfgStyles = this._configStyles();
    if (cfgStyle.textContent !== cfgStyles) cfgStyle.textContent = cfgStyles;

    // Parse the new content off-screen and patch only what differs.
    const template = document.createElement("template");
    template.innerHTML =
      `${title ? `<div class="card-header">${esc(title)}</div>` : ""}` +
      `<div class="card-body">${body}</div>`;
    morphChildren(root.querySelector("ha-card"), template.content);

    this._updateSizeMode(this.clientWidth);
  }

  /** Create the static frame of the card: stylesheets and an empty ha-card. */
  _buildSkeleton() {
    this.shadowRoot.innerHTML =
      `<style>${STYLES}</style><style data-fm="config"></style><ha-card></ha-card>`;
  }

  /** Attach the delegated click / keyboard listeners (once per card). */
  _wireClientActions() {
    const root = this.shadowRoot;
    const actionOf = (e) => e.target?.closest?.(".client-action");
    root.addEventListener("click", (e) => {
      const el = actionOf(e);
      if (!el) return;
      e.stopPropagation();
      this._handleClientAction(el);
    });
    root.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      const el = actionOf(e);
      if (!el) return;
      e.preventDefault();
      e.stopPropagation();
      this._handleClientAction(el);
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
    const showNodeRate = this._config?.show_node_rate === true;
    if (!showNodeRate) return "";
    const showTx = this._config?.show_node_tx === true;
    const showRx = this._config?.show_node_rx === true;
    if (!showTx && !showRx) return "";
    const mode = this._config?.transfer_metric_mode ?? "aggregate";
    const clients = Array.isArray(node.clients) ? node.clients : [];

    let txKbps = 0;
    let rxKbps = 0;
    let labelPrefix = "";

    if (mode === "uplink") {
      txKbps = node.parent_cur_tx_kbps || node.parent_max_tx_kbps || 0;
      rxKbps = node.parent_cur_rx_kbps || node.parent_max_rx_kbps || 0;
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
      const isDownstreamNode = ["slave", "switch"].includes(String(node.role || "").toLowerCase());
      if (isDownstreamNode) {
        // For repeaters/switches, aggregate mode should prefer uplink speed
        // (connection to parent/master) over sum of client throughput.
        txKbps = node.parent_cur_tx_kbps || node.parent_max_tx_kbps || node.clients_cur_tx_kbps_total || 0;
        rxKbps = node.parent_cur_rx_kbps || node.parent_max_rx_kbps || node.clients_cur_rx_kbps_total || 0;
      } else {
        txKbps = node.clients_cur_tx_kbps_total || node.parent_cur_tx_kbps || node.parent_max_tx_kbps || 0;
        rxKbps = node.clients_cur_rx_kbps_total || node.parent_cur_rx_kbps || node.parent_max_rx_kbps || 0;
      }
      labelPrefix = "Agg ";
    }

    // Final fallback: if the selected metric mode yields no value, show
    // negotiated/current uplink speed instead (common for switch-linked nodes).
    if (!txKbps && !rxKbps) {
      txKbps = node.parent_cur_tx_kbps || node.parent_max_tx_kbps || 0;
      rxKbps = node.parent_cur_rx_kbps || node.parent_max_rx_kbps || 0;
      if (txKbps || rxKbps) labelPrefix = "Uplink ";
    }

    const tx = showTx ? fmtSpeed(txKbps) : null;
    const rx = showRx ? fmtSpeed(rxKbps) : null;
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
    // If the attribute is missing (older integration payload), keep the node
    // visible for backwards compatibility.
    if (!linkState) return true;
    return linkState === "CONNECTED";
  }

  _visibleClients(clients) {
    if (!this._config?.hide_offline_nodes) return clients;
    return clients.filter((client) => String(client?.connection_state || "").toUpperCase() === "CONNECTED");
  }

  _sortClients(clients) {
    const sorted = this._sortClientsByMode(clients);
    if (!this._config?.group_by_connection) return sorted;
    // Array.prototype.sort is stable, so the order inside a group is kept.
    return sorted.sort((a, b) => connectionRank(a) - connectionRank(b));
  }

  _sortClientsByMode(clients) {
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
    if (!pa) return 1;   // unknown IP last
    if (!pb) return -1;  // known IP first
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
    if (!ma) return 1;   // unknown MAC last
    if (!mb) return -1;  // known MAC first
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

// ── Visual editor ─────────────────────────────────────────────────────────────
//
// FritzMeshCardEditor is the UI editor element rendered inside the card
// configuration dialog when the user picks the "Visual Editor" tab.
//
// HA protocol:
//   • HA calls FritzMeshCard.getConfigElement() to obtain this element.
//   • It then calls setConfig(config) with the current card YAML.
//   • It sets the `hass` property so the entity picker can query entity IDs.
//   • Whenever the user changes a field, the editor must fire a
//     "config-changed" CustomEvent with { detail: { config } } so HA can
//     update the YAML pane and the live preview.

class FritzMeshCardEditor extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this._config = {};
    this._hass   = null;
  }

  /** Receive the current card config – re-renders the form. */
  setConfig(config) {
    this._config = { ...config };
    this._render();
  }

  /**
   * Receive the HA instance.
   *
   * HA assigns `hass` on every state change anywhere in the system.  The form
   * only depends on hass for the list of selectable topology sensors, so we
   * re-render only when that list changes.  Rebuilding innerHTML on every
   * update would close open <select> dropdowns and drop input focus.
   */
  set hass(hass) {
    this._hass = hass;
    if (this._applicableEntities().join("|") !== this._renderedEntitiesKey) {
      this._render();
    }
  }

  _render() {
    const entities = this._applicableEntities();
    this._renderedEntitiesKey = entities.join("|");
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
    const currentGroupByConnection = cfgBool(this._config.group_by_connection, false);
    const currentColorLinesBySpeed = cfgBool(this._config.color_lines_by_speed, false);
    const currentSpeedLow = sanitizeThreshold(this._config.speed_threshold_low, SPEED_DEFAULTS.low);
    const currentSpeedMedium = sanitizeThreshold(this._config.speed_threshold_medium, SPEED_DEFAULTS.medium);
    const currentSpeedColorLow = sanitizeHexColor(this._config.speed_color_low, SPEED_DEFAULTS.colorLow);
    const currentSpeedColorMedium = sanitizeHexColor(this._config.speed_color_medium, SPEED_DEFAULTS.colorMedium);
    const currentSpeedColorHigh = sanitizeHexColor(this._config.speed_color_high, SPEED_DEFAULTS.colorHigh);
    const currentShowNodeModel = cfgBool(this._config.show_node_model, true);
    const currentShowNodeFirmware = cfgBool(this._config.show_node_firmware, true);
    const currentShowNodeVendor = cfgBool(this._config.show_node_vendor, false);
    const currentShowNodeMac = cfgBool(this._config.show_node_mac, false);
    const currentShowNodeIp = cfgBool(this._config.show_node_ip, false);
    const currentShowUplinkInterface = cfgBool(this._config.show_uplink_interface, false);
    const currentShowUplinkState = cfgBool(this._config.show_uplink_state, false);
    const currentShowClientConnection = cfgBool(this._config.show_client_connection, true);
    const currentShowClientIp = cfgBool(this._config.show_client_ip, true);
    const currentShowClientMac = cfgBool(this._config.show_client_mac, false);
    const currentShowClientInterface = cfgBool(this._config.show_client_interface, false);
    const currentShowWifiStandard = cfgBool(this._config.show_wifi_standard, false);
    const currentShowClientNetwork = cfgBool(this._config.show_client_network, false);
    const currentShowClientRates = cfgBool(this._config.show_client_rates, false);
    const currentShowNodeRate = cfgBool(this._config.show_node_rate, true);
    const currentShowNodeTx = cfgBool(this._config.show_node_tx, true);
    const currentShowNodeRx = cfgBool(this._config.show_node_rx, true);

    this.shadowRoot.innerHTML = `
      <style>
        .card-config {
          display: flex;
          flex-direction: column;
          gap: 12px;
          padding: 12px 0;
        }
        label {
          display: block;
          font-size: 0.86rem;
          font-weight: 600;
          margin-bottom: 6px;
        }
        select,
        input {
          box-sizing: border-box;
          width: 100%;
          padding: 8px;
          border-radius: 6px;
          border: 1px solid var(--divider-color, #d0d0d0);
          background: var(--card-background-color, #fff);
          color: var(--primary-text-color, #111);
          font: inherit;
        }
        .hint {
          margin-top: 4px;
          font-size: 0.78rem;
          color: var(--secondary-text-color, #777);
        }
        .toggle-row {
          display: flex;
          align-items: center;
          gap: 8px;
          margin-bottom: 0;
        }
        .toggle-row input[type="checkbox"] {
          width: auto;
          margin: 0;
          padding: 0;
        }
      </style>
      <div class="card-config">
        <div>
          <label for="entity-select">Topology sensor (required)</label>
          <select id="entity-select">
            <option value="">Select an entity...</option>
            ${entities.map((entityId) => `
              <option value="${esc(entityId)}" ${entityId === currentEntity ? "selected" : ""}>
                ${esc(entityId)}
              </option>
            `).join("")}
          </select>
          <div class="hint">Only FritzMesh topology sensors are shown here.</div>
        </div>

        <div>
          <label for="entity-input">Or enter entity id manually</label>
          <input
            id="entity-input"
            type="text"
            placeholder="sensor.fritz_box_mesh_..._topology"
            value="${esc(currentEntity)}"
          />
        </div>

        <div>
          <label for="title-input">Card title (optional)</label>
          <input
            id="title-input"
            type="text"
            placeholder="FRITZ!Box Mesh Topology"
            value="${esc(currentTitle)}"
          />
          <div class="hint">Leave empty to use default title.</div>
        </div>

        <div>
          <label for="name-info-display">Name detail display</label>
          <select id="name-info-display">
            <option value="mesh_node" ${currentNameInfoDisplay === "mesh_node" ? "selected" : ""}>Connected mesh node</option>
            <option value="connection_state" ${currentNameInfoDisplay === "connection_state" ? "selected" : ""}>Connection state</option>
          </select>
          <div class="hint">Defines what the More Info popup shows when clicking a device name.</div>
        </div>

        <div>
          <label for="node-sort">Node sorting</label>
          <select id="node-sort">
            <option value="default" ${currentNodeSort === "default" ? "selected" : ""}>Default</option>
            <option value="name" ${currentNodeSort === "name" ? "selected" : ""}>By name</option>
            <option value="ip" ${currentNodeSort === "ip" ? "selected" : ""}>By IP</option>
            <option value="mac" ${currentNodeSort === "mac" ? "selected" : ""}>By MAC</option>
          </select>
          <div class="hint">Sorts slave/repeater nodes in the topology list.</div>
        </div>

        <div>
          <label class="toggle-row" for="group-by-connection"><input id="group-by-connection" type="checkbox" ${currentGroupByConnection ? "checked" : ""} /><span>Group clients by connection</span></label>
          <div class="hint">Lists LAN clients first, then WiFi by band (2.4, 5, 6 GHz). The sorting above applies inside each group.</div>
        </div>

        <div>
          <label for="transfer-metric-mode">Transfer metric mode</label>
          <select id="transfer-metric-mode">
            <option value="aggregate" ${currentTransferMetricMode === "aggregate" ? "selected" : ""}>Aggregate</option>
            <option value="uplink" ${currentTransferMetricMode === "uplink" ? "selected" : ""}>Uplink only</option>
            <option value="max_single" ${currentTransferMetricMode === "max_single" ? "selected" : ""}>Max single client</option>
            <option value="average" ${currentTransferMetricMode === "average" ? "selected" : ""}>Average client</option>
          </select>
          <div class="hint">Controls TX/RX metric shown on master and repeater cards.</div>
        </div>

        <div>
          <label class="toggle-row" for="hide-offline-nodes">
            <input
              id="hide-offline-nodes"
              type="checkbox"
              ${currentHideOfflineNodes ? "checked" : ""}
            />
            <span>Hide offline nodes</span>
          </label>
          <div class="hint">Hides disconnected repeaters, disconnected clients, and all unassigned devices.</div>
        </div>

        <div>
          <label for="url-template">URL template (for IP clicks)</label>
          <input
            id="url-template"
            type="text"
            placeholder="http://{ip}"
            value="${esc(currentUrlTemplate)}"
          />
          <div class="hint">Use <code>{ip}</code> as placeholder, e.g. <code>https://{ip}</code>.</div>
        </div>

        <div>
          <label>Node details (optional)</label>
          <label class="toggle-row" for="show-node-rate"><input id="show-node-rate" type="checkbox" ${currentShowNodeRate ? "checked" : ""} /><span>Show node RX/TX line</span></label>
          <label class="toggle-row" for="show-node-tx"><input id="show-node-tx" type="checkbox" ${currentShowNodeTx ? "checked" : ""} /><span>Show TX</span></label>
          <label class="toggle-row" for="show-node-rx"><input id="show-node-rx" type="checkbox" ${currentShowNodeRx ? "checked" : ""} /><span>Show RX</span></label>
          <label class="toggle-row" for="show-node-model"><input id="show-node-model" type="checkbox" ${currentShowNodeModel ? "checked" : ""} /><span>Show model</span></label>
          <label class="toggle-row" for="show-node-firmware"><input id="show-node-firmware" type="checkbox" ${currentShowNodeFirmware ? "checked" : ""} /><span>Show firmware</span></label>
          <label class="toggle-row" for="show-node-vendor"><input id="show-node-vendor" type="checkbox" ${currentShowNodeVendor ? "checked" : ""} /><span>Show vendor</span></label>
          <label class="toggle-row" for="show-node-mac"><input id="show-node-mac" type="checkbox" ${currentShowNodeMac ? "checked" : ""} /><span>Show MAC</span></label>
          <label class="toggle-row" for="show-node-ip"><input id="show-node-ip" type="checkbox" ${currentShowNodeIp ? "checked" : ""} /><span>Show IP</span></label>
          <label class="toggle-row" for="show-uplink-interface"><input id="show-uplink-interface" type="checkbox" ${currentShowUplinkInterface ? "checked" : ""} /><span>Show uplink interface</span></label>
          <label class="toggle-row" for="show-uplink-state"><input id="show-uplink-state" type="checkbox" ${currentShowUplinkState ? "checked" : ""} /><span>Show uplink state</span></label>
        </div>

        <div>
          <label>Client details (optional)</label>
          <label class="toggle-row" for="show-client-connection"><input id="show-client-connection" type="checkbox" ${currentShowClientConnection ? "checked" : ""} /><span>Show connection label</span></label>
          <label class="toggle-row" for="show-client-ip"><input id="show-client-ip" type="checkbox" ${currentShowClientIp ? "checked" : ""} /><span>Show IP</span></label>
          <label class="toggle-row" for="show-client-mac"><input id="show-client-mac" type="checkbox" ${currentShowClientMac ? "checked" : ""} /><span>Show MAC</span></label>
          <label class="toggle-row" for="show-client-interface"><input id="show-client-interface" type="checkbox" ${currentShowClientInterface ? "checked" : ""} /><span>Show interface name</span></label>
          <label class="toggle-row" for="show-wifi-standard"><input id="show-wifi-standard" type="checkbox" ${currentShowWifiStandard ? "checked" : ""} /><span>Show WiFi standard (e.g. Wi-Fi 6)</span></label>
          <label class="toggle-row" for="show-client-network"><input id="show-client-network" type="checkbox" ${currentShowClientNetwork ? "checked" : ""} /><span>Show guest/home network icon (WiFi)</span></label>
          <label class="toggle-row" for="show-client-rates"><input id="show-client-rates" type="checkbox" ${currentShowClientRates ? "checked" : ""} /><span>Show TX/RX rates</span></label>
        </div>

        <div>
          <label for="line-color">Line color</label>
          <input id="line-color" type="color" value="${esc(currentLineColor)}" />
        </div>

        <div>
          <label>Uplink line colouring</label>
          <label class="toggle-row" for="color-lines-by-speed"><input id="color-lines-by-speed" type="checkbox" ${currentColorLinesBySpeed ? "checked" : ""} /><span>Colour lines by connection speed</span></label>
          <div class="hint">Applies to client lines and repeater/switch uplinks. Lines without speed data keep the line colour.</div>
        </div>

        <div>
          <label for="speed-threshold-low">Low speed below (Mbit/s)</label>
          <input id="speed-threshold-low" type="number" min="0" step="1" value="${esc(String(currentSpeedLow))}" />
        </div>

        <div>
          <label for="speed-threshold-medium">Medium speed below (Mbit/s)</label>
          <input id="speed-threshold-medium" type="number" min="0" step="1" value="${esc(String(currentSpeedMedium))}" />
        </div>

        <div>
          <label for="speed-color-low">Low speed color</label>
          <input id="speed-color-low" type="color" value="${esc(currentSpeedColorLow)}" />
        </div>

        <div>
          <label for="speed-color-medium">Medium speed color</label>
          <input id="speed-color-medium" type="color" value="${esc(currentSpeedColorMedium)}" />
        </div>

        <div>
          <label for="speed-color-high">High speed color</label>
          <input id="speed-color-high" type="color" value="${esc(currentSpeedColorHigh)}" />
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
          <div class="hint">Scales all card text from 80% to 140%.</div>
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

    const entitySelect = this.shadowRoot.querySelector("#entity-select");
    const entityInput = this.shadowRoot.querySelector("#entity-input");
    const titleInput = this.shadowRoot.querySelector("#title-input");
    const nameInfoDisplayInput = this.shadowRoot.querySelector("#name-info-display");
    const nodeSortInput = this.shadowRoot.querySelector("#node-sort");
    const transferMetricModeInput = this.shadowRoot.querySelector("#transfer-metric-mode");
    const hideOfflineNodesInput = this.shadowRoot.querySelector("#hide-offline-nodes");
    const urlTemplateInput = this.shadowRoot.querySelector("#url-template");
    const lineColorInput = this.shadowRoot.querySelector("#line-color");
    const accentColorInput = this.shadowRoot.querySelector("#accent-color");
    const textDimColorInput = this.shadowRoot.querySelector("#text-dim-color");
    const fontScaleInput = this.shadowRoot.querySelector("#font-scale");
    const masterPanelStartColorInput = this.shadowRoot.querySelector("#master-panel-start-color");
    const masterPanelEndColorInput = this.shadowRoot.querySelector("#master-panel-end-color");
    const showNodeRateInput = this.shadowRoot.querySelector("#show-node-rate");
    const showNodeTxInput = this.shadowRoot.querySelector("#show-node-tx");
    const showNodeRxInput = this.shadowRoot.querySelector("#show-node-rx");
    const showNodeModelInput = this.shadowRoot.querySelector("#show-node-model");
    const showNodeFirmwareInput = this.shadowRoot.querySelector("#show-node-firmware");
    const showNodeVendorInput = this.shadowRoot.querySelector("#show-node-vendor");
    const showNodeMacInput = this.shadowRoot.querySelector("#show-node-mac");
    const showNodeIpInput = this.shadowRoot.querySelector("#show-node-ip");
    const showUplinkInterfaceInput = this.shadowRoot.querySelector("#show-uplink-interface");
    const showUplinkStateInput = this.shadowRoot.querySelector("#show-uplink-state");
    const showClientConnectionInput = this.shadowRoot.querySelector("#show-client-connection");
    const showClientIpInput = this.shadowRoot.querySelector("#show-client-ip");
    const showClientMacInput = this.shadowRoot.querySelector("#show-client-mac");
    const showClientInterfaceInput = this.shadowRoot.querySelector("#show-client-interface");
    const showClientNetworkInput = this.shadowRoot.querySelector("#show-client-network");
    const showClientRatesInput = this.shadowRoot.querySelector("#show-client-rates");

    entitySelect?.addEventListener("change", (e) => {
      const val = e.target.value;
      const cfg = { ...this._config };
      if (val) cfg.entity = val;
      this._dispatch(cfg);
      if (entityInput) entityInput.value = val;
    });

    entityInput?.addEventListener("change", (e) => {
      const val = e.target.value?.trim();
      const cfg = { ...this._config };
      if (val) cfg.entity = val;
      else delete cfg.entity;
      this._dispatch(cfg);
    });

    titleInput?.addEventListener("change", (e) => {
      const val = e.target.value;
      const cfg = { ...this._config };
      if (val !== "") cfg.title = val;
      else delete cfg.title;
      this._dispatch(cfg);
    });

    nameInfoDisplayInput?.addEventListener("change", (e) => {
      const val = e.target.value;
      const cfg = { ...this._config, name_info_display: val };
      this._dispatch(cfg);
    });

    nodeSortInput?.addEventListener("change", (e) => {
      const val = e.target.value;
      const cfg = { ...this._config, node_sort: val };
      this._dispatch(cfg);
    });

    transferMetricModeInput?.addEventListener("change", (e) => {
      const val = e.target.value;
      const cfg = { ...this._config, transfer_metric_mode: val };
      this._dispatch(cfg);
    });

    hideOfflineNodesInput?.addEventListener("change", (e) => {
      const cfg = { ...this._config };
      if (e.target.checked) cfg.hide_offline_nodes = true;
      else delete cfg.hide_offline_nodes;
      this._dispatch(cfg);
    });

    urlTemplateInput?.addEventListener("change", (e) => {
      const val = e.target.value?.trim();
      const cfg = { ...this._config };
      if (val) cfg.url_template = val;
      else delete cfg.url_template;
      this._dispatch(cfg);
    });

    lineColorInput?.addEventListener("change", (e) => {
      const cfg = { ...this._config, line_color: sanitizeHexColor(e.target.value, "#4caf50") };
      this._dispatch(cfg);
    });

    accentColorInput?.addEventListener("change", (e) => {
      const cfg = { ...this._config, accent_color: sanitizeHexColor(e.target.value, "#1976d2") };
      this._dispatch(cfg);
    });

    textDimColorInput?.addEventListener("change", (e) => {
      const cfg = { ...this._config, text_dim_color: sanitizeHexColor(e.target.value, "#888888") };
      this._dispatch(cfg);
    });

    fontScaleInput?.addEventListener("change", (e) => {
      const cfg = { ...this._config, font_scale: sanitizeFontScale(e.target.value, 100) };
      this._dispatch(cfg);
    });

    masterPanelStartColorInput?.addEventListener("change", (e) => {
      const cfg = {
        ...this._config,
        master_panel_start_color: sanitizeHexColor(e.target.value, "#1565c0"),
      };
      this._dispatch(cfg);
    });

    masterPanelEndColorInput?.addEventListener("change", (e) => {
      const cfg = {
        ...this._config,
        master_panel_end_color: sanitizeHexColor(e.target.value, "#1e88e5"),
      };
      this._dispatch(cfg);
    });

    const q = (sel) => this.shadowRoot.querySelector(sel);
    const bindSpeed = (sel, key, sanitize) => {
      q(sel)?.addEventListener("change", (e) => {
        this._dispatch({ ...this._config, [key]: sanitize(e.target.value) });
      });
    };
    bindSpeed("#speed-threshold-low", "speed_threshold_low", (v) => sanitizeThreshold(v, SPEED_DEFAULTS.low));
    bindSpeed("#speed-threshold-medium", "speed_threshold_medium", (v) => sanitizeThreshold(v, SPEED_DEFAULTS.medium));
    bindSpeed("#speed-color-low", "speed_color_low", (v) => sanitizeHexColor(v, SPEED_DEFAULTS.colorLow));
    bindSpeed("#speed-color-medium", "speed_color_medium", (v) => sanitizeHexColor(v, SPEED_DEFAULTS.colorMedium));
    bindSpeed("#speed-color-high", "speed_color_high", (v) => sanitizeHexColor(v, SPEED_DEFAULTS.colorHigh));

    const bindBool = (input, key) => {
      input?.addEventListener("change", (e) => {
        const cfg = { ...this._config };
        if (e.target.checked) cfg[key] = true;
        else cfg[key] = false;
        this._dispatch(cfg);
      });
    };
    bindBool(q("#color-lines-by-speed"), "color_lines_by_speed");
    bindBool(q("#group-by-connection"), "group_by_connection");
    bindBool(showNodeModelInput, "show_node_model");
    bindBool(showNodeRateInput, "show_node_rate");
    bindBool(showNodeTxInput, "show_node_tx");
    bindBool(showNodeRxInput, "show_node_rx");
    bindBool(showNodeFirmwareInput, "show_node_firmware");
    bindBool(showNodeVendorInput, "show_node_vendor");
    bindBool(showNodeMacInput, "show_node_mac");
    bindBool(showNodeIpInput, "show_node_ip");
    bindBool(showUplinkInterfaceInput, "show_uplink_interface");
    bindBool(showUplinkStateInput, "show_uplink_state");
    bindBool(showClientConnectionInput, "show_client_connection");
    bindBool(showClientIpInput, "show_client_ip");
    bindBool(showClientMacInput, "show_client_mac");
    bindBool(showClientInterfaceInput, "show_client_interface");
    bindBool(showClientNetworkInput, "show_client_network");
    bindBool(this.shadowRoot.querySelector("#show-wifi-standard"), "show_wifi_standard");
    bindBool(showClientRatesInput, "show_client_rates");
  }

  /** Fire the config-changed event that HA listens for. */
  _dispatch(config) {
    this._config = config;
    this.dispatchEvent(new CustomEvent("config-changed", {
      detail:   { config },
      bubbles:  true,
      composed: true,
    }));
  }

  /**
   * Filter Lovelace entity picker to sensors that look like FritzMesh topology.
   *
   * We intentionally allow fallback by entity-id pattern for startup timing:
   * states can be incomplete while the editor first opens.
   */
  _isApplicableEntity(entityId) {
    if (!entityId || !entityId.startsWith("sensor.")) return false;

    const state = this._hass?.states?.[entityId];
    const attrs = state?.attributes ?? {};

    // Strong signal: topology payload attributes provided by this integration.
    if (Array.isArray(attrs.mesh_nodes)) return true;
    if (Array.isArray(attrs.unassigned_clients)) return true;

    // Fallback signal for early startup or unavailable state object.
    return entityId.endsWith("_topology");
  }

  _applicableEntities() {
    if (!this._hass?.states) return [];
    return Object.keys(this._hass.states)
      .filter((entityId) => this._isApplicableEntity(entityId))
      .sort((a, b) => a.localeCompare(b));
  }
}

// ── Styles ────────────────────────────────────────────────────────────────────
//
// All CSS is scoped to the shadow DOM, so it cannot leak into the surrounding
// Lovelace dashboard and vice versa.  We use CSS custom properties (variables)
// to pull colours from the active HA theme where possible.
//
// Layout summary:
//   .layout        – flex row: left panel + right tree
//   .master-panel  – sticky left column (blue gradient card)
//   .tree          – right scrollable column with a vertical green backbone line
//   .section       – one row of the tree (master clients, or one slave + clients)
//   .section-row   – horizontal branch from backbone to the label/slave-card
//   .clients       – stacked list of client rows within a section
//   .client-row    – single device row (line + label + icon + name + IP)

const STYLES = `
/* ── CSS custom properties (theme integration) ── */
:host {
  display: block;
  height: 100%;
  min-height: 0;
  font-size: var(--fm-font-scale, 100%);
  /* Green for connection lines; we avoid using HA theme green to guarantee
     visibility on both light and dark themes. */
  --green:      #4caf50;
  --green-fade: rgba(76,175,80,.18);
  /* Blue for active device names and slave icon colour (LAN-connected). */
  --blue-dark:  #1565c0;
  --blue:       #1976d2;
  /* Pull text and background colours from the active HA theme. */
  --text-dim:   var(--secondary-text-color, #888);
  --card-bg:    var(--card-background-color, #fff);
  --divider:    var(--divider-color, #e0e0e0);
  --sec-bg:     var(--secondary-background-color, #f5f5f5);
}
/* Clip and stretch card body for grid-constrained layouts. */
ha-card {
  overflow: hidden;
  height: 100%;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

/* ── Card header ── */
.card-header {
  padding: 14px 16px 10px;
  font-size: 1.05em;
  font-weight: 700;
  color: var(--primary-text-color);
  border-bottom: 1px solid var(--divider);
}
/* Scroll both directions when card is constrained by grid rows/columns. */
.card-body {
  padding: 12px 14px 16px;
  overflow: auto;
  flex: 1;
  min-height: 0;
  box-sizing: border-box;
}

/* ── Two-column layout ── */
.layout {
  display: flex;
  gap: 16px;
  align-items: flex-start; /* both columns start at the top */
  min-width: 0;
  min-height: 0;
}

/* ── LEFT: master FRITZ!Box panel ── */
.master-panel {
  flex-shrink: 0;    /* never shrink; keep a fixed width */
  width: 152px;
  /* Blue gradient matching AVM's brand colours */
  background: linear-gradient(155deg, var(--master-panel-start, #1565c0) 0%, var(--master-panel-end, #1e88e5) 100%);
  color: #fff;
  border-radius: 12px;
  padding: 14px 12px;
  box-shadow: 0 3px 10px rgba(21,101,192,.4);
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  gap: 3px;
  /* Sticky: the master panel stays in view as the user scrolls the tree. */
  position: sticky;
  top: 0;
  align-self: flex-start;
}
.mp-icon { width: 52px; height: 52px; color: rgba(255,255,255,.9); margin-bottom: 2px; }
.mp-icon svg { width: 100%; height: 100%; }
.mp-name  { font-weight: 700; font-size: .9em; line-height: 1.25; }
.mp-model { font-size: .72em; opacity: .82; margin-top: 1px; }
.mp-ip    { font-size: .72em; font-family: monospace; opacity: .9; }
.mp-fw    { font-size: .66em; opacity: .65; }
.mp-rate {
  margin-top: 4px;
  font-size: .66em;
  opacity: .92;
  display: flex;
  align-items: center;
  gap: 4px;
}
.mp-rate svg { width: 12px; height: 12px; }
/* "HEIMNETZ" badge (German for "home network") – AVM branding convention. */
.mp-badge {
  margin-top: 8px;
  background: rgba(255,255,255,.22);  /* semi-transparent white pill */
  border-radius: 4px;
  padding: 2px 10px;
  font-size: .66em;
  font-weight: 800;
  letter-spacing: .1em;
}

/* ── RIGHT: tree column ── */
.tree {
  flex: 1;         /* take up remaining horizontal space */
  min-width: 0;    /* allow shrinking below content width (prevents overflow) */
  min-height: 0;
  /* The vertical green line that forms the tree backbone.
     Each section branches off this line with a ::before pseudo-element. */
  border-left: 2px solid var(--green);
  margin-left: 4px;
}

/* Medium cards: slightly tighter spacing and narrower master panel. */
:host([data-size="medium"]) .layout { gap: 12px; }
:host([data-size="medium"]) .master-panel { width: 132px; padding: 12px 10px; position: static; }
:host([data-size="medium"]) .mp-icon { width: 44px; height: 44px; }
:host([data-size="medium"]) .cl-label { min-width: 96px; }
:host([data-size="medium"]) .cl-line { width: 34px; }

/* Compact cards: stack master panel above tree for narrow columns. */
:host([data-size="compact"]) .layout {
  flex-direction: column;
  gap: 10px;
}
:host([data-size="compact"]) .master-panel {
  position: static;
  width: auto;
  max-width: none;
  align-self: stretch;
  border-radius: 10px;
}
:host([data-size="compact"]) .tree {
  border-left: none;
  margin-left: 0;
}
:host([data-size="compact"]) .section {
  padding-left: 0;
}
:host([data-size="compact"]) .section-row::before {
  display: none;
}
:host([data-size="compact"]) .h-line,
:host([data-size="compact"]) .cl-line {
  width: 14px;
}
:host([data-size="compact"]) .clients {
  margin-left: 0;
  padding-left: 0;
}
:host([data-size="compact"]) .slave-card {
  min-width: 0;
  max-width: 100%;
}
:host([data-size="compact"]) .cl-label {
  min-width: 78px;
}

/* ── Section: one entry in the tree (master clients or one slave + clients) ── */
.section {
  padding: 10px 0 6px 22px;  /* left padding creates space for the branch lines */
  position: relative;
}
/* Last section: reduce bottom padding so the backbone line doesn't overshoot. */
.section:last-child {
  padding-bottom: 2px;
}

/* ── Section row: the horizontal branch from backbone to label / slave card ── */
.section-row {
  display: flex;
  align-items: center;
  gap: 5px;
  position: relative;
  margin-bottom: 6px;
}
/*
 * The ::before pseudo-element draws the short horizontal stub that connects
 * the vertical backbone to the label or slave card.  It is placed on
 * .section-row (rather than .section) so that top:50% + translateY(-50%)
 * perfectly centres the line with the row content, regardless of the row's
 * height (which varies between the simple "Clients" label and the taller
 * slave card).
 */
.section-row::before {
  content: "";
  position: absolute;
  left: -22px;        /* aligns with the padding-left on .section */
  top: 50%;
  transform: translateY(-50%);
  width: 22px;
  height: 2px;
  /* --link-color is set inline per slave row when colouring by uplink speed. */
  background: var(--link-color, var(--green));
}

/* ── Horizontal extension line (backbone → label in slave sections) ── */
/* Extends the visual connection between the backbone and the LAN/WiFi badge. */
.h-line {
  height: 2px;
  width: 22px;
  flex-shrink: 0;
}
/* Solid line for LAN connections. */
.h-line.lan  { background: var(--link-color, var(--green)); }
/* Dashed line for WiFi connections (repeating gradient trick). */
.h-line.wifi {
  background-image: repeating-linear-gradient(
    to right, var(--link-color, var(--green)) 0, var(--link-color, var(--green)) 5px,
    transparent 5px, transparent 10px);
}

/* ── Row label (e.g. "LAN", "WiFi", "Clients") ── */
.row-label {
  font-size: .68em;
  font-weight: 600;
  white-space: nowrap;
  flex-shrink: 0;
  border-radius: 3px;
  padding: 1px 6px;
  border: 1px solid var(--green-fade);
  color: var(--green);
  background: var(--green-fade);
}
/* WiFi label uses a slightly lighter green to visually distinguish from LAN. */
.wifi-label { color: #66bb6a; border-color: rgba(102,187,106,.3); background: rgba(102,187,106,.1); }
.lan-label  { color: var(--green); }

/* ── Slave repeater card ── */
.slave-card {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 7px 11px 7px 9px;
  border-radius: 9px;
  background: var(--sec-bg);
  border: 1px solid var(--divider);
  flex-shrink: 0;
  min-width: 120px;
  max-width: 220px;   /* prevent very long names from breaking the layout */
}
/* Unassigned section card gets a dashed border and reduced opacity. */
.unassigned { opacity: .65; border-style: dashed; }

.sc-icon      { width: 26px; height: 26px; flex-shrink: 0; }
.sc-icon svg  { width: 100%; height: 100%; }
/* LAN-connected slave → blue icon to match the master panel colour. */
.sc-lan       { color: var(--blue); }
/* WiFi-connected slave → green icon to match the WiFi line colour. */
.sc-wifi      { color: #43a047; }

.sc-info  { min-width: 0; }  /* allow text to shrink and truncate */
.sc-name  { font-weight: 700; font-size: .88em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sc-model { font-size: .7em; color: var(--text-dim); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-top: 1px; }
.sc-rate {
  margin-top: 2px;
  font-size: .66em;
  color: var(--text-dim);
  display: flex;
  align-items: center;
  gap: 4px;
}
.sc-rate svg { width: 12px; height: 12px; }
.sc-badge {
  display: inline-block;
  margin-top: 4px;
  background: var(--blue);
  color: #fff;
  font-size: .6em;
  font-weight: 800;
  letter-spacing: .07em;
  padding: 1px 5px;
  border-radius: 3px;
}

/* ── Client list within a section ── */
.clients {
  display: flex;
  flex-direction: column;
  gap: 1px;           /* tight spacing for dense lists */
  /* Pull client rows back to the section start so each cl-line begins at the
     vertical backbone without a visible gap. */
  margin-left: -22px;
  padding-left: 0;
}

/* Nested repeater branches (slave-of-slave) */
.children {
  position: relative;
  margin-left: 24px;
  margin-top: 14px;
  border-left: 2px solid var(--green);
}
.children::before {
  content: "";
  position: absolute;
  top: 0;
  left: -48px;
  width: 48px;
  height: 2px;
  background: var(--green);
}
:host([data-size="compact"]) .children {
  margin-left: 0;
  padding-left: 10px;
  border-left: 1px solid var(--green-fade);
}
:host([data-size="compact"]) .children::before {
  left: -10px;
  width: 10px;
  height: 1px;
  background: var(--green-fade);
}

/* ── Individual client row ── */
.client-row {
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: 26px;
  padding: 2px 0;
}
/* Disconnected devices fade out to distinguish them from active ones. */
.client-row.off { opacity: .38; }

/* Short horizontal line connecting the client to its section's backbone. */
.cl-line       { flex-shrink: 0; width: 48px; height: 2px; }
.cl-line.lan   { background: var(--link-color, var(--green)); }
.cl-line.wifi  {
  background-image: repeating-linear-gradient(
    to right, var(--link-color, var(--green)) 0, var(--link-color, var(--green)) 5px,
    transparent 5px, transparent 10px);
}

/* Speed / band label (e.g. "5 GHz → 867 Mbit/s"). */
.cl-label {
  font-size: .7em;
  color: var(--text-dim);
  min-width: 118px;   /* fixed width keeps device names left-aligned */
  flex-shrink: 0;
  white-space: nowrap;
}

/* Small WiFi / LAN icon next to the speed label. */
.cl-icon      { width: 15px; height: 15px; flex-shrink: 0; color: var(--text-dim); }
.cl-icon svg  { width: 100%; height: 100%; }
.cl-net       { width: 13px; height: 13px; }
.cl-net.guest { color: var(--warning-color, #ffa600); }

/* Device hostname: blue + bold when connected, plain when disconnected. */
.cl-name { font-size: .84em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.client-row:not(.off) .cl-name { color: var(--blue); font-weight: 500; }

/* IP address in monospace (only shown when known). */
.cl-ip { font-size: .68em; font-family: monospace; color: var(--text-dim); white-space: nowrap; margin-left: 2px; flex-shrink: 0; }

/* Click actions (name and IP) */
.client-action {
  border: 0;
  padding: 0;
  margin: 0;
  background: transparent;
  text-align: left;
  cursor: pointer;
  font: inherit;
}
.client-action:hover {
  text-decoration: underline;
}
.client-action:focus-visible {
  outline: 2px solid var(--blue);
  outline-offset: 1px;
  border-radius: 2px;
}

/* Placeholder shown when a mesh node has no clients. */
.no-clients { font-size: .8em; color: var(--text-dim); font-style: italic; padding: 4px 0; }

/* ── Status / error messages ── */
.msg       { display: flex; align-items: center; gap: 10px; padding: 16px 0; font-size: .9em; color: var(--text-dim); }
.msg.warn  { color: var(--warning-color, #e6a817); }  /* orange for unavailable state */
.msg svg   { width: 24px; height: 24px; flex-shrink: 0; }
`;

// ── Registration ──────────────────────────────────────────────────────────────
//
// customElements.define() registers FritzMeshCard as the implementation for
// the "fritzmesh-card" custom element tag.  The guard prevents an error if
// the script is somehow loaded twice (e.g. after a hot-reload).

if (!customElements.get("fritzmesh-card")) {
  customElements.define("fritzmesh-card", FritzMeshCard);
  customElements.define("fritzmesh-card-editor", FritzMeshCardEditor);

  // On a cold (uncached) load HA renders the dashboard before this script
  // finishes downloading.  It finds "fritzmesh-card" undefined, shows
  // "Configuration error", and does not retry on its own.
  //
  // Fix: dispatch `ll-rebuild` directly on `hui-root`, the Lovelace shadow
  // component that owns the handler.  Dispatching on `window` does NOT work
  // because events cannot travel downward through shadow DOM boundaries.
  //
  // We retry until hui-root is found (it may not be mounted yet if this
  // script loads very quickly, before Lovelace has initialised).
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
  })(20); // up to 20 × 250 ms = 5 s of retries

  // Log a styled banner to the browser console so users can confirm the
  // card version at a glance when troubleshooting.
  console.info(
    `%c FRITZMESH-CARD %c v${CARD_VERSION} `,
    "color:#fff;background:#1565c0;font-weight:700;padding:2px 4px;border-radius:3px 0 0 3px",
    "color:#1565c0;background:#fff;font-weight:700;padding:2px 4px;border-radius:0 3px 3px 0;border:1px solid #1565c0"
  );
}

// Register the card in HA's custom-cards registry so it appears in the
// dashboard card picker UI with a name and description.
// The ??= operator only assigns if window.customCards is null/undefined.
window.customCards ??= [];
window.customCards.push({
  type:        "fritzmesh-card",
  name:        "FRITZ Mesh Card",
  description: "Visualises which devices are connected to which mesh node.",
  preview:     false,  // set true to show a live preview in the card picker
});
