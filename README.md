# FRITZ!Box Mesh — Home Assistant Custom Component

Shows which devices are connected to which mesh node (FRITZ!Box master or repeaters/slaves) in your AVM FRITZ!Box mesh network.

<img src="meshcard.png" width="400">

:exclamation: **This is an unofficial component that is not officially supported by FRITZ!/AVM**

Disclaimer: No Affiliation with AVM FRITZ!
This project is an independent, open-source software developed by David Werth. 
It is not affiliated with, endorsed by, sponsored by, or otherwise connected to AVM GmbH (the makers of FRITZ! products) in any way. 
I have no business relationship with AVM, and this software is provided for informational purposes only.

## Features

- **Native HA entities** — sensors and binary sensors appear directly in HA, no YAML, no MQTT
- **Per mesh node** — Connected/WiFi/LAN count sensors plus current RX/TX rate sensors and an Uplink sensor (LAN/WiFi) for repeaters
- **Per client device** — connectivity binary sensor, Mesh Node sensor, Connection type sensor
- **Custom dashboard card with visual editor** — configure sorting, click behavior target, transfer metric mode, colors, and font scaling in UI
- **Dynamic discovery** — new devices appearing on the network are added without restarting HA
- **Config flow UI** — set up via Settings → Devices & services, no files to edit
- **Auto-refresh** — polls the FRITZ!Box every N seconds (configurable, default 60 s)

## Prerequisites

- Home Assistant 2024.12.0 or newer
- AVM FRITZ!Box with mesh enabled (FRITZ!OS 7.0+)
- A FRITZ!Box user account with **Smart Home** or admin permissions
  - FRITZ!Box UI → **System → FRITZ!Box Users** → create / select a user → enable access rights

## Installation

### Via Marketplace (recommended, Home Assistant 2026.11 or newer)

Since Home Assistant 2026.11 the built-in Marketplace replaces HACS.

1. Open **Settings → Marketplace** (administrators only)
2. Click **Add from link** in the top right corner
3. Enter `https://github.com/werthdavid/homeassistant-fritzmesh` and click **Add**
4. Install **FRITZ! Mesh**
5. Restart Home Assistant if it asks you to (always required after an update)

### Via HACS (Home Assistant older than 2026.11)

1. Open HACS → ⋮ → **Custom repositories**
2. Add `https://github.com/werthdavid/homeassistant-fritzmesh` as type **Integration**
3. Install **FRITZ! Mesh**
4. Restart Home Assistant

### Manual

1. Copy `custom_components/fritzmesh/` into your HA `config/custom_components/` directory:
   ```
   config/
   └── custom_components/
       └── fritzmesh/       ← copy this whole folder
   ```
2. Restart Home Assistant

### Docker without Marketplace or HACS

If Home Assistant runs in a Docker container, [`scripts/update_fritzmesh_ha.sh`](scripts/update_fritzmesh_ha.sh) installs the integration and keeps it up to date. Download it to the Docker host, make it executable (`chmod +x`) and run it:

```bash
./update_fritzmesh_ha.sh
```

It compares the installed version with the latest release, replaces `custom_components/fritzmesh` only when a newer one exists and then **restarts the container**. Your configuration and entities are kept.

| Option | Default | Description |
|---|---|---|
| `-c <container>` | `homeassistant` | Name of the Home Assistant container |
| `-d <config_dir>` | `/config` | Config directory inside the container |
| `-n` | off | Do not restart the container; restart Home Assistant yourself |

The container needs internet access to GitHub. Thanks to [@weechatter](https://github.com/weechatter) for the original script.

## Setup

1. **Settings → Devices & services → Add integration → search "FRITZ Mesh"**
2. Fill in the form:

   | Field | Default | Description |
   |---|---|---|
   | Host | `192.168.178.1` | IP or hostname of your FRITZ!Box |
   | Port | `49000` | TR-064 port (`49000` HTTP, `49443` HTTPS) |
   | Username | _(empty)_ | FRITZ!Box username |
   | Password | _(empty)_ | FRITZ!Box password |
   | Use TLS | off | Enable for HTTPS (set port to 49443) |
   | Poll interval | `60` | Seconds between topology refreshes |
   | Debug raw JSON output | `off` | `off`, `log`, `file`, `log_and_file` |

3. Click **Submit** — HA validates the credentials and creates the integration

### Choosing which devices get entities

By default every device in the mesh gets three entities. In larger networks this adds up quickly, because guests and devices with changing MAC addresses create new entities each time. Under **Settings → Devices & services → FRITZ! Mesh → ⚙️** you can limit this:

| Option | Default | Description |
|---|---|---|
| Create entities for | `All devices` | `All devices`, `Selected devices only` or `No devices` |
| Selected devices | _(empty)_ | The devices that get entities with `Selected devices only`. They keep their entities while offline |
| Create entities for network switches | on | Turn off if switches keep reappearing with new MAC addresses |

When you save, the entities of all devices you excluded are **removed from Home Assistant**. Entity IDs of the remaining devices do not change. The card always shows every device.

Devices that are no longer part of the mesh can also be deleted individually on their device page.

## Using the card

The card is registered automatically as a dashboard resource. If it does not show up in the card picker, reload the browser page once (a tab that was already open when the integration was added does not know the card yet). You can check the registration under **Settings → Dashboards → ⋮ → Resources**: there must be an entry `/fritzmesh/fritzmesh-card.js?v=...`.

- Find the ID of the topology entity of the mesh master (e.g. `sensor.fritz_box_mesh_192_168_178_1_topology`)
- Edit a **dashboard**, add a card and search for **"FRITZ Mesh Card"** (listed under the custom cards), or choose **Manual** and use the following YAML:
```yaml
type: custom:fritzmesh-card
entity: sensor.fritz_box_mesh_192_168_178_1_topology
```

### Visual editor options

The card supports full UI configuration in the visual card editor:

| Option | Values | Description |
|---|---|---|
| Name detail display | `Connected mesh node`, `Connection state` | Defines which entity is shown in **More Info** when clicking a device name |
| Node sorting | `Default`, `By name`, `By IP`, `By MAC` | Sort order for repeater sections and client lists |
| Group clients by connection | `on`, `off` (default `off`) | Lists the clients of each node grouped by connection: LAN first, then WiFi by band (2.4 GHz, 5 GHz, 6 GHz). The selected sorting applies inside each group. YAML: `group_by_connection: true` |
| Show WiFi standard | `on`, `off` (default `off`) | Adds the WiFi standard to the connection label, e.g. `5 GHz · Wi-Fi 6 → 867 Mbit/s`. It is the newest standard both the client and its access point support, not necessarily what the link negotiated. YAML: `show_wifi_standard: true` |
| Transfer metric mode | `Aggregate`, `Uplink only`, `Max single client`, `Average client` | Metric shown as TX/RX label on master and repeater cards |
| Hide offline nodes | `on`, `off` | Hides disconnected repeaters and disconnected/unassigned client devices |
| URL template | e.g. `http://{ip}`, `https://{ip}` | Used when clicking IP addresses (IPs are always clickable) |
| Line / Accent / Text colors | color pickers | Card appearance customization |
| Colour lines by connection speed | `on`, `off` (default `off`) | Colours each client line by the speed shown in its connection label, and each repeater/switch branch line by its uplink speed (slower of RX/TX; current rate, falling back to negotiated maximum). Lines without speed data or with a disconnected link keep the line color |
| Low / Medium speed below | Mbit/s (default `50` / `100`) | Thresholds: below *low* → low color, below *medium* → medium color, otherwise high color |
| Low / Medium / High speed color | color pickers (default red / yellow / green) | Colors used for speed colouring |
| Master panel gradient start/end | color pickers | Color customization for the blue mesh-master panel |
| Font size scale | `80`–`140` | Scales card text size in percent |

YAML equivalent for speed colouring:

```yaml
type: custom:fritzmesh-card
entity: sensor.fritz_box_mesh_192_168_178_1_topology
color_lines_by_speed: true
speed_threshold_low: 50        # Mbit/s
speed_threshold_medium: 100    # Mbit/s
speed_color_low: "#f44336"
speed_color_medium: "#ffc107"
speed_color_high: "#4caf50"
```

## Entities created

**Per mesh node** (device = the FRITZ!Box / repeater):

| Entity | Type | Example value |
|---|---|---|
| `{node} Connected Devices` | sensor | `5` |
| `{node} WiFi Devices` | sensor | `3` |
| `{node} LAN Devices` | sensor | `2` |
| `{node} Current RX Rate` | sensor | `1733000` (`kbit/s`) |
| `{node} Current TX Rate` | sensor | `1201000` (`kbit/s`) |
| `{node} Uplink` | sensor | `LAN` or `WiFi` — how a repeater or switch reaches its parent node; unknown while the uplink is down. Not created for the mesh master |

**Per client device** (device = laptop, phone, etc., identified by MAC):

| Entity | Type | Example value |
|---|---|---|
| `{client}` (connectivity) | binary_sensor | `on` / `off` |
| `{client} Mesh Node` | sensor | `"FRITZ!Box 7590"` |
| `{client} Connection` | sensor | `"WiFi"` / `"LAN"` |
| `{client} Signal Strength` | sensor | `-52` dBm (WiFi clients only, disabled by default) |

## Troubleshooting

**"Cannot connect" during setup:**
- Verify the FRITZ!Box IP, port (49000 for HTTP, 49443 for HTTPS), and TLS setting
- Ensure the FRITZ!Box user has Smart Home or admin access rights

**"Invalid auth" during setup:**
- Double-check username and password in FRITZ!Box UI → System → FRITZ!Box Users

**Devices show generic names (e.g. long UIDs):**
- Assign friendly names in the FRITZ!Box UI → **Home Network → Network → Devices & Accounts**

**Repeaters not appearing:**
- Ensure devices are configured as a FRITZ!Box mesh (not just WiFi extenders)
  — FRITZ!Box UI → **Home Network → Mesh**

**Need to inspect raw FRITZ!Box mesh JSON:**
- Set **Debug raw JSON output** to:
  - `log` → writes JSON to Home Assistant logs
  - `file` → writes JSON to `config/fritzmesh_debug/<host>_mesh_raw.json`
  - `log_and_file` → both

---

## How It Works

Uses the [FRITZconnection](https://github.com/kbr/FRITZconnection) Python library:

1. TR-064 SOAP call to `Hosts1.X_AVM-DE_GetMeshListPath` → gets the mesh list URL
2. Fetches the mesh JSON from the FRITZ!Box (authenticated)
3. Parses `nodes[] → node_interfaces[] → node_links[]` to build the topology tree
4. Cross-references with `FRITZHosts.get_hosts_info()` to add IP addresses and hostnames
