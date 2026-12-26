const defaults = {
  enabled: false, token: "", port: 8765, readOnly: false, allowJs: false,
  approval: "all", onlyAllowed: true, allowed: "", blocked: ""
};

// The only tools the built-in agent may use. JavaScript is not among them.
const PANEL_TOOLS = ["list_tabs", "open_tab", "close_tab", "switch_tab", "navigate", "go_back", "snapshot",
  "click", "type", "select_option", "press_key", "drag", "scroll", "download", "list_downloads", "upload_file"];
