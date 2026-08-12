# Lark Project CLI Setup Guide

## Quick Start

```bash
# Option 1: npx (recommended, no install needed)
npx lark-project-cli setup

# Option 2: Global install
npm install -g lark-project-cli
lark-project setup
```

The interactive wizard guides you through all configuration steps. Config is saved to `~/.lark-project/config` and works globally.

---

## Team Deployment

### Step 1: Admin Setup (one-time)

Run as space admin:

```bash
npx lark-project-cli setup
# or if globally installed: lark-project setup
```

Choose "Admin first-time setup", complete the wizard, then share the following via a secure channel:
- Plugin ID
- Plugin Secret (**must be sent via encrypted channel, never in plain text chat**)
- Project Key

### Step 2: Member Join

Team members run:

```bash
npx lark-project-cli setup --join
# or if globally installed: lark-project setup --join
```

Enter the credentials from admin, then select yourself from the team member list. Config is saved to `~/.lark-project/config` and works from any directory.

### CI/CD Environment

Configure via environment variables, no interaction needed:

```bash
export LARK_PROJECT_KEY=my-project
export LARK_PLUGIN_ID=MII_xxx
export LARK_PLUGIN_SECRET=xxx
export LARK_USER_KEY=xxx
npx lark-project-cli setup --env
```

---

## Manual Configuration (step by step)

If the wizard doesn't work for your case, follow these steps manually.

### Prerequisites

- Joined a Lark Project space
- Have space admin permissions (or admin assists with plugin creation)
- Node.js 18+

### Step 1: Find Project Space Key

Open Lark Project, enter your workspace, check the browser address bar:

```
https://project.feishu.cn/my-project/story/all
                               ^^^^^^^^^^
                               This is your LARK_PROJECT_KEY
```

### Step 2: Create Plugin

1. Enter Lark Project space
2. Click **"Space Settings"** in the bottom left
3. Find **"Plugin Management"** in the left menu
4. Click **"Create Plugin"**
5. Enter plugin name (e.g., "CLI Tool"), click create
6. After creation, **Plugin ID** and **Plugin Secret** are displayed

> **Important: Plugin Secret is shown only once — copy it immediately!**

Direct link: `https://project.feishu.cn/{PROJECT_KEY}/settings/plugin`

### Step 3: Get User Key

**Option A (recommended)**: Run `lark-project setup`, the wizard lists team members for you to select.

**Option B**: Go to Space Settings → Member Management → find your account → view user_key.

Direct link: `https://project.feishu.cn/{PROJECT_KEY}/settings/member`

### Step 4: Create Config File

Create global config file `~/.lark-project/config`:

```bash
mkdir -p ~/.lark-project
cat > ~/.lark-project/config << 'EOF'
LARK_BASE_URL="https://project.feishu.cn"
LARK_PROJECT_KEY="your-project-key"
LARK_PLUGIN_ID="your-plugin-id"
LARK_PLUGIN_SECRET="your-plugin-secret"
LARK_USER_KEY="your-user-key"
EOF
chmod 600 ~/.lark-project/config
```

> You can also create a `.env` file in your project directory to override specific global config values.

### Step 5: Verify

```bash
lark-project list-types
```

If you see a list of work item types, the configuration is successful.

---

## Plugin Permissions

After creating a plugin, it has basic read permissions by default. If you encounter 403 errors, check the following permissions:

| Feature | Required Permission |
|---------|-------------------|
| View work items | Work item read |
| Search work items | Work item read |
| Upload files | Work item edit |
| View team members | Team member read |

Configure in Lark Project → Space Settings → Plugin Management → Select plugin → Permission settings.

---

## Network Environment

### Proxy Settings

If you're behind a proxy, set the following environment variable:

```bash
export HTTPS_PROXY=http://proxy.company.com:8080
lark-project setup
```

### Private Deployment

If using a private deployment of Lark Project, change `LARK_BASE_URL` to your private deployment address during configuration.

---

## MCP Integration (optional)

If you use Claude Code or other MCP-compatible tools, you can configure the Lark Project MCP Server.

1. Build the local MCP Server: `npm run build`
2. Copy `mcp.example.json` into your MCP client configuration.
3. Inject the same `LARK_PROJECT_KEY`、`LARK_PLUGIN_ID`、`LARK_PLUGIN_SECRET` and `LARK_USER_KEY` used by the CLI through the client environment. Do not write real secrets into the configuration file.

---

## Troubleshooting

When encountering issues, run the diagnostic command first:

```bash
lark-project doctor
```

Automatically checks config files, credential validity, network connectivity, and API permissions, with fix suggestions.

## Common Issues

### "Failed to get plugin token"

- Check `LARK_PLUGIN_ID` and `LARK_PLUGIN_SECRET` are correct
- Ensure Secret has no extra spaces or newlines
- Ensure the plugin is not disabled

### "Authentication failed (401)"

- Plugin ID or Secret is incorrect
- Plugin may have been deleted or disabled, check in the admin console

### "Permission denied (403)"

- Plugin is not authorized to access the target space
- Insufficient plugin permissions, refer to "Plugin Permissions" above

### "Connection timeout"

- Check `LARK_BASE_URL` is correct (default `https://project.feishu.cn`)
- If behind a firewall, set `HTTPS_PROXY` environment variable
- If using VPN, ensure VPN is connected

### "DNS resolution failed"

- Check network connection
- Ensure DNS configuration is correct
- Try `ping project.feishu.cn` to confirm reachability

### Can't find work item types

- Confirm the space for `LARK_PROJECT_KEY` exists
- Confirm your account has joined the space
- Confirm the plugin is associated with the space
