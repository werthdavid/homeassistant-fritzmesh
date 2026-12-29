"""Decides which mesh clients and nodes get Home Assistant entities.

The mesh topology contains every device the FRITZ!Box has ever seen, including
guests and devices with changing MAC addresses.  The options let the user limit
entities to selected clients and skip network switches.  Only the entities are
affected: the topology sensor (and the Lovelace card) always shows everything.
"""
from __future__ import annotations

import logging
from typing import Any

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers import device_registry as dr
from homeassistant.helpers import entity_registry as er

from .const import (
    CLIENT_MODE_ALL,
    CLIENT_MODE_NONE,
    CONF_CLIENT_MODE,
    CONF_SWITCH_ENTITIES,
    CONF_TRACKED_CLIENTS,
    DEFAULT_CLIENT_MODE,
    DEFAULT_SWITCH_ENTITIES,
    DOMAIN,
)
from .coordinator import FritzMeshCoordinator
from .fritz_mesh import ClientDevice, MeshNode

_LOGGER = logging.getLogger(__name__)

# Suffixes of the unique IDs ("{entry_id}_{mac}_{suffix}") built in sensor.py
# and binary_sensor.py.
_CLIENT_SUFFIXES = ("mesh_node", "connection", "connected", "signal_strength")
_NODE_SUFFIXES = (
    "connected_devices",
    "wifi_devices",
    "lan_devices",
    "current_rx_rate",
    "current_tx_rate",
    "uplink",
)


def client_mode(entry: ConfigEntry) -> str:
    """Return the configured client mode."""
    return entry.options.get(CONF_CLIENT_MODE, DEFAULT_CLIENT_MODE)


def selected_macs(entry: ConfigEntry) -> list[str]:
    """Return the MAC addresses selected in the options."""
    return list(entry.options.get(CONF_TRACKED_CLIENTS, []))


def is_client_tracked(entry: ConfigEntry, mac: str) -> bool:
    """Return True if the client with this MAC should have entities."""
    mode = client_mode(entry)
    if mode == CLIENT_MODE_ALL:
        return True
    if mode == CLIENT_MODE_NONE:
        return False
    return mac.upper() in {m.upper() for m in selected_macs(entry)}


def _is_switch(node: MeshNode) -> bool:
    """Return True for network switches, which are not real mesh nodes."""
    return node.role == "switch"


def is_node_tracked(entry: ConfigEntry, node: MeshNode) -> bool:
    """Return True if the mesh node or switch should have entities."""
    if not _is_switch(node):
        return True
    return entry.options.get(CONF_SWITCH_ENTITIES, DEFAULT_SWITCH_ENTITIES)


def _device_names(hass: HomeAssistant, entry: ConfigEntry) -> dict[str, str]:
    """Return upper-case MAC -> name each device had when it was last seen."""
    return {
        identifier.upper(): device.name
        for device in dr.async_entries_for_config_entry(
            dr.async_get(hass), entry.entry_id
        )
        for domain, identifier in device.identifiers
        if domain == DOMAIN and device.name
    }


@callback
def tracked_clients(
    hass: HomeAssistant, entry: ConfigEntry, coordinator: FritzMeshCoordinator
) -> dict[str, ClientDevice]:
    """Return MAC -> client for all clients that should have entities.

    Explicitly selected clients are always included, even when they are missing
    from the current topology, so their entities stay available after a restart.
    """
    clients = {
        mac: client
        for mac, (client, _) in coordinator.data.clients_by_mac.items()
        if is_client_tracked(entry, mac)
    }
    if client_mode(entry) in (CLIENT_MODE_ALL, CLIENT_MODE_NONE):
        return clients

    present = {mac.upper() for mac in clients}
    stored_names = _device_names(hass, entry)
    for mac in selected_macs(entry):
        if mac.upper() not in present:
            clients[mac] = ClientDevice(
                uid="",
                name=stored_names.get(mac.upper(), mac),
                mac=mac,
                connection_type="",
                connection_state="DISCONNECTED",
            )
    return clients


@callback
def client_choices(
    hass: HomeAssistant, entry: ConfigEntry, coordinator: FritzMeshCoordinator | None
) -> list[dict[str, Any]]:
    """Return the select options for the options flow, sorted by name."""
    names: dict[str, tuple[str, str | None]] = {}
    if coordinator is not None and coordinator.data is not None:
        for mac, (client, _) in coordinator.data.clients_by_mac.items():
            names[mac] = (client.name or mac, client.ip)

    # Keep selected clients selectable while they are offline.
    known = {mac.upper() for mac in names}
    stored_names = _device_names(hass, entry)
    for mac in selected_macs(entry):
        if mac.upper() not in known:
            names[mac] = (stored_names.get(mac.upper(), mac), None)

    return [
        {
            "value": mac,
            "label": " · ".join(part for part in (name, ip, mac) if part),
        }
        for mac, (name, ip) in sorted(
            names.items(), key=lambda item: (item[1][0].lower(), item[0])
        )
    ]


def _split_unique_id(entry: ConfigEntry, unique_id: str) -> tuple[str, str] | None:
    """Split a unique ID into (mac, suffix), or None if it is not per device."""
    prefix = f"{entry.entry_id}_"
    if not unique_id.startswith(prefix):
        return None
    rest = unique_id[len(prefix):]
    for suffix in (*_CLIENT_SUFFIXES, *_NODE_SUFFIXES):
        if rest.endswith(f"_{suffix}"):
            return rest[: -len(suffix) - 1], suffix
    return None


@callback
def async_remove_untracked(
    hass: HomeAssistant, entry: ConfigEntry, coordinator: FritzMeshCoordinator
) -> None:
    """Remove entities and devices the options exclude.

    Also removes client entities of network switches: earlier versions listed
    a switch as an unassigned client as well.  Repeaters are never removed
    here, because a repeater that is missing may only be offline.
    """
    entity_registry = er.async_get(hass)
    device_registry = dr.async_get(hass)
    switches_tracked = entry.options.get(CONF_SWITCH_ENTITIES, DEFAULT_SWITCH_ENTITIES)
    nodes = {
        mac.upper(): node for mac, node in coordinator.data.mesh_nodes_by_mac.items()
    }

    def _is_untracked_switch(mac: str, device_id: str | None) -> bool:
        if switches_tracked:
            return False
        if (node := nodes.get(mac.upper())) is not None:
            return _is_switch(node)
        # A switch that is gone: recognise it by what was stored at the time.
        device = device_registry.async_get(device_id) if device_id else None
        if device is None:
            return False
        return (device.model or "").strip().lower() == "switch" or (
            (device.name or "").upper() == f"SWITCH {mac.upper()}"
        )

    affected_devices: set[str] = set()
    removed = 0
    for entity in er.async_entries_for_config_entry(entity_registry, entry.entry_id):
        if (parts := _split_unique_id(entry, entity.unique_id)) is None:
            continue
        mac, suffix = parts
        if suffix in _CLIENT_SUFFIXES:
            node = nodes.get(mac.upper())
            untracked = not is_client_tracked(entry, mac) or (
                node is not None and _is_switch(node)
            )
        else:
            untracked = _is_untracked_switch(mac, entity.device_id)
        if untracked:
            if entity.device_id:
                affected_devices.add(entity.device_id)
            entity_registry.async_remove(entity.entity_id)
            removed += 1

    # Remove devices that lost their last entity of this entry.  A device can be
    # shared with other integrations (same MAC connection): then only detach
    # this entry and leave the device to them.
    for device_id in affected_devices:
        if any(
            entity.config_entry_id == entry.entry_id
            for entity in er.async_entries_for_device(
                entity_registry, device_id, include_disabled_entities=True
            )
        ):
            continue
        if (device := device_registry.async_get(device_id)) is None:
            continue
        if set(device.config_entries) - {entry.entry_id}:
            device_registry.async_update_device(
                device_id, remove_config_entry_id=entry.entry_id
            )
        else:
            device_registry.async_remove_device(device_id)

    if removed:
        _LOGGER.info("Removed %s entities of untracked devices", removed)
