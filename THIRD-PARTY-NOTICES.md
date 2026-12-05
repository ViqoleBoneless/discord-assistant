# Third-party notices

## Inter typeface

The bundled Inter Regular and SemiBold fonts are copyright 2016 The Inter Project Authors and are distributed under the SIL Open Font License 1.1. See the [upstream project](https://github.com/rsms/inter) and the [bundled license](public/licenses/Inter-OFL.txt).

## DiscordAsistanLogin plugin

The plugin for Vencord clients retains its GPL-3.0-or-later license headers and the attribution to Vendicated and contributors. See the [plugin source](public/plugins/DiscordAsistanLogin).

## LAME MP3 encoder

Soundboard MP3 encoding uses @breezystack/lamejs 1.2.7, the JavaScript port of the LAME MP3 encoder, under LGPL-3.0. The library is used without source modifications.

- LAME: https://lame.sourceforge.net/
- JavaScript package and source: https://github.com/shijinyu/lamejs
- Versioned package: https://www.npmjs.com/package/@breezystack/lamejs/v/1.2.7
- Upstream notice: public/licenses/lamejs-LICENSE.txt
- LGPL v3 text: public/licenses/LGPL-3.0.txt
- Unmodified distributed module: public/licenses/lamejs-1.2.7.js

The application source and package-lock.json retain the dependency version and integrity hash. Rebuild or substitute the module using the source project (`npm ci`, then `npm run build` / the Windows build script). The encoder module is not modified by this project; the generated application bundle includes it through Vite.
