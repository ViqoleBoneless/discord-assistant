<p align="center">
  <img src="public/mark.png" width="88" height="88" alt="DiscordAsistan logo">
</p>

<h1 align="center">DiscordAsistan</h1>

<p align="center">A Windows workspace for Discord archives, server management, and webhook design.</p>

<p align="center">
  <a href="README.tr.md">Türkçe</a> ·
  <a href="#get-started">Get started</a> ·
  <a href="#what-you-can-do">Features</a> ·
  <a href="https://github.com/ViqoleBoneless/discord-assistant/releases">Releases</a> ·
  <a href="LICENSE">GPL-3.0</a>
</p>

![DiscordAsistan workspace with shortcuts to conversations, the archive library, and server management](docs/screenshots/en/01-overview.png)

Save a conversation and read it offline. Compare two snapshots of your server before applying changes. Draft a webhook announcement and see how it will look in Discord. DiscordAsistan brings these workflows together with an English and Turkish interface.

## What you can do

| Workspace | What it helps you do |
| --- | --- |
| **Conversation archives** | Back up accessible conversations and attachments, search by author, date, or text, and export ZIP archives with an offline HTML reader. The library supports incremental backups, integrity checks, and password-encrypted archive export. |
| **Server management** | Review roles, channels, permissions, and audit records. Save server structures as templates, compare snapshots, and preview supported changes before applying them. Use Conversations to back up messages and threads. |
| **Webhook Studio** | Build classic embeds and Discord Components V2 messages, preview layouts in light or dark mode, and import or export JSON. On Windows you can schedule classic webhook announcements. |
| **Media and text** | Organize emoji and sticker archives, prepare soundboard clips, extract embeds, and create Discord timestamps or colored ANSI text. |
| **Desktop tools** | Customize Rich Presence, audit server permissions, or draft an action plan with Gemini and review it before execution. Download Protection can check Discord attachments through VirusTotal with the optional client integration. |
| **Anti Beast** | Start with a sample message link, then find matching images sent from your account in DMs and servers. Review the matches before confirming deletion. |

### Anti Beast

![Anti Beast showing the sample message link, time range, and image matches](docs/screenshots/en/anti-beast.png)

<details>
<summary>See the archive library, server templates, and Webhook Studio</summary>

**Archive library**

![Local archive library with ZIP import and archive integrity tools](docs/screenshots/en/04-library.png)

**Server templates**

![Server template workspace with a preview of roles and channels](docs/screenshots/en/11-server-cloner.png)

**Webhook Studio**

![Webhook Studio with a classic embed draft beside its message preview](docs/screenshots/en/07-webhook-studio.png)

</details>

## Get started

1. On Windows, check [GitHub Releases](https://github.com/ViqoleBoneless/discord-assistant/releases) for a Windows package. If you download a ZIP, extract the full package and open **DiscordAsistan.exe**. The desktop app uses Microsoft Edge WebView2.
2. Choose **Continue without an account** to open local tools. Try importing an archive in **Library** or creating a timestamp in **Text & Markdown Studio**.
3. Press **Ctrl+K** to find a tool or **Ctrl+F** to search the archive library.

The Windows Release build uses a self-signed certificate. Windows may show an unknown publisher warning or block the executable under some security policies. [Microsoft SmartScreen documentation](https://learn.microsoft.com/windows/apps/package-and-deploy/smartscreen-reputation).

### Accounts and external services

Discord prohibits automating normal user accounts outside its OAuth2 and bot API. Use supported bot and webhook workflows and grant only the permissions they require. [Discord's policy on automated user accounts](https://support.discord.com/hc/en-us/articles/115002192352-Automated-User-Accounts-Self-Bots).

Archives are stored locally. The Gemini key stays in memory while the assistant is open. Gemini receives your conversation and, if you select a server, its name and ID. VirusTotal uses a key stored in your Windows profile and can receive the selected attachment if an existing report is unavailable.

## Build from source

The interface uses React, TypeScript, and Vite. Tauri and Rust handle Windows integration, and native archives are indexed with SQLite.

On Windows, install Node.js **22.13+** or a newer supported LTS, stable Rust with the MSVC toolchain, Microsoft C++ Build Tools, and WebView2. [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/#windows).

```powershell
git clone https://github.com/ViqoleBoneless/discord-assistant.git discordasistan
cd discordasistan
npm ci
npm run tauri -- dev
```

Run the checks below. Use `.\Build-Windows.ps1` to compile the portable Windows executable.

```powershell
npm test
npm run build
cargo test --locked --release --manifest-path src-tauri/Cargo.toml
```

The interface lives in [`src/`](src), native commands in [`src-tauri/`](src-tauri), and automated tests in [`tests/`](tests).

## Contribute

Open an [issue](https://github.com/ViqoleBoneless/discord-assistant/issues) with the app version, your Windows version, and steps to reproduce the problem. Remove account credentials, webhook URLs, and private messages from logs and screenshots before attaching them. Pull requests are welcome.

## License

DiscordAsistan is available under the [GNU General Public License, version 3](LICENSE). Third-party components keep their original terms. [Third-party notices](THIRD-PARTY-NOTICES.md).

*This is an unofficial, open-source project and is not affiliated with, endorsed, or sponsored by Discord Inc.*
