"""Config flow for FRITZ!Box Mesh integration.

Home Assistant uses "config flows" to drive the UI wizard that appears when
a user clicks "Add Integration".  This module defines the single-step form
that collects FRITZ!Box connection details, validates them by attempting a
real connection, and stores the result as a ConfigEntry.

Flow steps
──────────
  async_step_user  – The only step: show a form, validate credentials,
                     create the entry on success.

Error handling
──────────────
  "cannot_connect" – Network unreachable, wrong port, etc.
  "invalid_auth"   – HTTP 401/403 or keyword "auth" in the exception message.
  "unknown"        – Anything else (shown for unexpected exceptions).
"""
from __future__ import annotations

from collections.abc import Mapping
import logging
from typing import Any

from fritzconnection.core.exceptions import FritzAuthorizationError, FritzSecurityError
import voluptuous as vol

from homeassistant import config_entries
from homeassistant.core import HomeAssistant
from homeassistant.data_entry_flow import FlowResult
from homeassistant.helpers.selector import (
    SelectSelector,
    SelectSelectorConfig,
    SelectSelectorMode,
    TextSelector,
    TextSelectorConfig,
    TextSelectorType,
)

from .const import (
    DOMAIN,
    CONF_HOST,
    CONF_PORT,
    CONF_USERNAME,
    CONF_PASSWORD,
    CONF_USE_TLS,
    CONF_POLL_INTERVAL,
    CONF_DEBUG_MODE,
    CONF_DEBUG_USE_JSON,
    CONF_DEBUG_JSON_PATH,
    CONF_CLIENT_MODE,
    CONF_TRACKED_CLIENTS,
    CONF_SWITCH_ENTITIES,
    CLIENT_MODE_CHOICES,
    CLIENT_MODE_SELECTED,
    DEFAULT_HOST,
    DEFAULT_PORT,
    DEFAULT_USE_TLS,
    DEFAULT_POLL_INTERVAL,
    DEFAULT_DEBUG_MODE,
    DEFAULT_DEBUG_USE_JSON,
    DEFAULT_DEBUG_JSON_PATH,
    DEFAULT_CLIENT_MODE,
    DEFAULT_SWITCH_ENTITIES,
    DEBUG_MODE_CHOICES,
)
from .fritz_mesh import FritzMeshFetcher, load_mesh_topology_from_json_file
from .tracking import client_choices

_LOGGER = logging.getLogger(__name__)

# ── Input schema ────────────────────────────────────────────────────────────
# voluptuous schema used to:
#   a) validate types submitted via the UI form, and
#   b) tell the HA frontend which fields to render and what defaults to show.
#
# vol.Required  → the field is mandatory; the form won't submit without it.
# vol.Optional  → the field may be left blank (empty string is fine for creds
#                 when the FRITZ!Box has no password set).
STEP_USER_SCHEMA = vol.Schema(
    {
        vol.Required(CONF_HOST, default=DEFAULT_HOST): str,
        vol.Required(CONF_PORT, default=DEFAULT_PORT): int,
        # Credentials are optional because some FRITZ!Box units ship without a
        # password on the local network.
        vol.Optional(CONF_USERNAME, default=""): str,
        # Explicit password selector so the value is always masked in the UI.
        vol.Optional(CONF_PASSWORD, default=""): TextSelector(
            TextSelectorConfig(
                type=TextSelectorType.PASSWORD, autocomplete="current-password"
            )
        ),
        vol.Required(CONF_USE_TLS, default=DEFAULT_USE_TLS): bool,
        vol.Required(CONF_POLL_INTERVAL, default=DEFAULT_POLL_INTERVAL): int,
        vol.Required(CONF_DEBUG_MODE, default=DEFAULT_DEBUG_MODE): vol.In(DEBUG_MODE_CHOICES),
        vol.Required(CONF_DEBUG_USE_JSON, default=DEFAULT_DEBUG_USE_JSON): bool,
        vol.Optional(CONF_DEBUG_JSON_PATH, default=DEFAULT_DEBUG_JSON_PATH): str,
    }
)

# Re-authentication only asks for the credentials; host, port and TLS stay.
STEP_REAUTH_SCHEMA = vol.Schema(
    {
        vol.Optional(CONF_USERNAME, default=""): str,
        vol.Optional(CONF_PASSWORD, default=""): TextSelector(
            TextSelectorConfig(
                type=TextSelectorType.PASSWORD, autocomplete="current-password"
            )
        ),
    }
)

# Raised by fritzconnection when the FRITZ!Box rejects the credentials.
_AUTH_ERRORS = (FritzAuthorizationError, FritzSecurityError)


def _build_options_schema(
    hass: HomeAssistant, config_entry: config_entries.ConfigEntry
) -> vol.Schema:
    """Build options schema with fallbacks to existing entry data."""
    current_poll = config_entry.options.get(
        CONF_POLL_INTERVAL,
        config_entry.data.get(CONF_POLL_INTERVAL, DEFAULT_POLL_INTERVAL),
    )
    current_debug = config_entry.options.get(
        CONF_DEBUG_MODE,
        config_entry.data.get(CONF_DEBUG_MODE, DEFAULT_DEBUG_MODE),
    )
    current_debug_use_json = config_entry.options.get(
        CONF_DEBUG_USE_JSON,
        config_entry.data.get(CONF_DEBUG_USE_JSON, DEFAULT_DEBUG_USE_JSON),
    )
    current_debug_json_path = config_entry.options.get(
        CONF_DEBUG_JSON_PATH,
        config_entry.data.get(CONF_DEBUG_JSON_PATH, DEFAULT_DEBUG_JSON_PATH),
    )
    coordinator = hass.data.get(DOMAIN, {}).get(config_entry.entry_id)
    return vol.Schema(
        {
            vol.Required(
                CONF_CLIENT_MODE,
                default=config_entry.options.get(CONF_CLIENT_MODE, DEFAULT_CLIENT_MODE),
            ): SelectSelector(
                SelectSelectorConfig(
                    options=CLIENT_MODE_CHOICES,
                    mode=SelectSelectorMode.LIST,
                    translation_key=CONF_CLIENT_MODE,
                )
            ),
            vol.Optional(
                CONF_TRACKED_CLIENTS,
                default=config_entry.options.get(CONF_TRACKED_CLIENTS, []),
            ): SelectSelector(
                SelectSelectorConfig(
                    options=client_choices(hass, config_entry, coordinator),
                    multiple=True,
                    mode=SelectSelectorMode.DROPDOWN,
                )
            ),
            vol.Required(
                CONF_SWITCH_ENTITIES,
                default=config_entry.options.get(
                    CONF_SWITCH_ENTITIES, DEFAULT_SWITCH_ENTITIES
                ),
            ): bool,
            vol.Required(CONF_POLL_INTERVAL, default=current_poll): int,
            vol.Required(CONF_DEBUG_MODE, default=current_debug): vol.In(DEBUG_MODE_CHOICES),
            vol.Required(CONF_DEBUG_USE_JSON, default=current_debug_use_json): bool,
            vol.Optional(CONF_DEBUG_JSON_PATH, default=current_debug_json_path): str,
        }
    )


async def _validate_input(hass: HomeAssistant, data: dict) -> None:
    """Validate credentials by attempting a real connection to the FRITZ!Box.

    Constructs a FritzMeshFetcher with the user-supplied values and calls
    fetch() in an executor thread (because fritzconnection is synchronous).
    Raises an exception on any failure so the caller can map it to an error
    key shown in the form.

    Args:
        hass: The Home Assistant instance (needed for async_add_executor_job).
        data: Dict matching STEP_USER_SCHEMA keys with user-supplied values.

    Raises:
        Exception: Any exception raised by FritzMeshFetcher.fetch() propagates
                   up; the caller distinguishes auth errors from network errors.
    """
    if data.get(CONF_DEBUG_USE_JSON, False):
        debug_json_path = str(data.get(CONF_DEBUG_JSON_PATH, "")).strip()
        if not debug_json_path:
            raise ValueError("debug_json_path is required when debug_use_json is enabled")
        await hass.async_add_executor_job(
            load_mesh_topology_from_json_file,
            debug_json_path,
            hass.config.path(),
        )
        return

    fetcher = FritzMeshFetcher(
        address=data[CONF_HOST],
        port=data[CONF_PORT],
        user=data.get(CONF_USERNAME, ""),
        password=data.get(CONF_PASSWORD, ""),
        use_tls=data.get(CONF_USE_TLS, False),
    )
    # fritzconnection performs blocking socket I/O, so we run it in a
    # thread-pool executor to avoid blocking the HA event loop.
    await hass.async_add_executor_job(fetcher.fetch)


class FritzMeshConfigFlow(config_entries.ConfigFlow, domain=DOMAIN):
    """Handle a UI config flow for FRITZ!Box Mesh.

    HA discovers this class via the `domain=DOMAIN` class argument and
    routes the "Add Integration" wizard to it.

    VERSION controls the config-entry schema version.  Bump this when
    migrating stored config data (requires an async_migrate_entry handler).
    """

    VERSION = 1

    @staticmethod
    def async_get_options_flow(
        config_entry: config_entries.ConfigEntry,
    ) -> config_entries.OptionsFlow:
        """Return the options flow handler."""
        return FritzMeshOptionsFlow(config_entry)

    async def async_step_user(self, user_input: dict | None = None) -> FlowResult:
        """Handle the initial setup step shown to the user.

        This method is called twice:
          1. With user_input=None  → render the blank form.
          2. With user_input=<dict> → validate the submitted values.

        On success  → create the config entry and finish the flow.
        On failure  → re-show the form with an inline error message.

        Args:
            user_input: None on first load; a dict of form values on submit.

        Returns:
            A FlowResult from one of:
              self.async_show_form()     – display (or re-display) the form
              self.async_create_entry()  – save the entry and close the flow
              self.async_abort()         – abort (e.g. already configured)
        """
        errors: dict[str, str] = {}

        if user_input is not None:
            # Use the hostname as a unique ID so that the same FRITZ!Box
            # cannot be added twice.  async_abort() is called automatically
            # if the ID is already registered.
            await self.async_set_unique_id(user_input[CONF_HOST])
            self._abort_if_unique_id_configured()

            try:
                # Attempt a real connection so that bad credentials are caught
                # here rather than after the entry is created.
                await _validate_input(self.hass, user_input)
            except _AUTH_ERRORS:
                errors["base"] = "invalid_auth"
            except Exception as err:
                _LOGGER.exception("Validation error: %s", err)
                if user_input.get(CONF_DEBUG_USE_JSON, False):
                    # No FRITZ!Box involved: the debug file could not be read.
                    errors["base"] = "invalid_debug_json"
                else:
                    errors["base"] = "cannot_connect"
            else:
                # Validation succeeded → persist the entry.
                # The title appears in the integrations list in HA's UI.
                return self.async_create_entry(
                    title=user_input[CONF_HOST],
                    data=user_input,
                )

        # Render (or re-render with errors) the configuration form.
        # `errors` is empty on first load; on re-render it contains keys like
        # {"base": "cannot_connect"} which HA maps to strings.json entries.
        return self.async_show_form(
            step_id="user",
            data_schema=STEP_USER_SCHEMA,
            errors=errors,
        )


    async def async_step_reauth(self, entry_data: Mapping[str, Any]) -> FlowResult:
        """Start re-authentication after the FRITZ!Box rejected the credentials."""
        return await self.async_step_reauth_confirm()

    async def async_step_reauth_confirm(
        self, user_input: dict | None = None
    ) -> FlowResult:
        """Ask for new credentials and store them in the existing entry."""
        entry = self._get_reauth_entry()
        errors: dict[str, str] = {}

        if user_input is not None:
            data = {
                **entry.data,
                CONF_USERNAME: user_input.get(CONF_USERNAME, ""),
                CONF_PASSWORD: user_input.get(CONF_PASSWORD, ""),
            }
            try:
                await _validate_input(self.hass, data)
            except _AUTH_ERRORS:
                errors["base"] = "invalid_auth"
            except Exception as err:
                _LOGGER.exception("Re-authentication error: %s", err)
                errors["base"] = "cannot_connect"
            else:
                # The entry's update listener reloads it when the data changed;
                # reload explicitly when the same credentials work again.
                if not self.hass.config_entries.async_update_entry(entry, data=data):
                    self.hass.config_entries.async_schedule_reload(entry.entry_id)
                return self.async_abort(reason="reauth_successful")

        return self.async_show_form(
            step_id="reauth_confirm",
            data_schema=self.add_suggested_values_to_schema(
                STEP_REAUTH_SCHEMA,
                {CONF_USERNAME: entry.data.get(CONF_USERNAME, "")},
            ),
            description_placeholders={"host": entry.data.get(CONF_HOST, "")},
            errors=errors,
        )


class FritzMeshOptionsFlow(config_entries.OptionsFlow):
    """Handle options for an existing FRITZ!Box Mesh config entry."""

    def __init__(self, config_entry: config_entries.ConfigEntry) -> None:
        """Initialise options flow."""
        self._config_entry = config_entry

    async def async_step_init(self, user_input: dict | None = None) -> FlowResult:
        """Manage options."""
        errors: dict[str, str] = {}
        if user_input is not None:
            if user_input[CONF_CLIENT_MODE] == CLIENT_MODE_SELECTED and not user_input.get(
                CONF_TRACKED_CLIENTS
            ):
                # Saving this would silently remove the entities of all clients.
                errors[CONF_TRACKED_CLIENTS] = "no_clients_selected"

            if user_input.get(CONF_DEBUG_USE_JSON, False):
                debug_json_path = str(user_input.get(CONF_DEBUG_JSON_PATH, "")).strip()
                if not debug_json_path:
                    errors["base"] = "invalid_debug_json"
                else:
                    try:
                        await self.hass.async_add_executor_job(
                            load_mesh_topology_from_json_file,
                            debug_json_path,
                            self.hass.config.path(),
                        )
                    except Exception as err:
                        _LOGGER.exception("Options validation error: %s", err)
                        errors["base"] = "invalid_debug_json"

            if not errors:
                return self.async_create_entry(title="", data=user_input)

        schema = _build_options_schema(self.hass, self._config_entry)
        if user_input is not None:
            schema = self.add_suggested_values_to_schema(schema, user_input)
        return self.async_show_form(
            step_id="init",
            data_schema=schema,
            errors=errors,
        )
